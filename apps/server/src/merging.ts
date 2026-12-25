import { bySystem } from "./acting.ts";
import { audit } from "./audit.ts";
import { now, sql, type Trx } from "./db.ts";
import type { PropertyStatus } from "./db-types.ts";
import { AppError } from "./errors.ts";
import { announce } from "./live.ts";
import { publicChanged } from "./public-change.ts";
import { evaluateOffer } from "./publishing.ts";
import { UNITS } from "./settings.ts";

/** Rows that only name the property. History (audit, property_change, property_merge) stays where it was written. */
const REFS = [
  { table: "property_correction", column: "property_id" },
  { table: "land_record", column: "property_id" },
  { table: "referral", column: "property_id" },
  { table: "complaint", column: "subject_id", subject: true },
  { table: "legal_order", column: "subject_id", subject: true },
  // Records merged into this one earlier.
  { table: "property", column: "merged_into" },
  // Flats and shops of a project.
  { table: "property", column: "project_id", key: "flats" },
] as const;

const keyOf = (ref: (typeof REFS)[number]) => ("key" in ref ? ref.key : ref.table);

interface Match {
  id: string;
  propertyId: string;
  candidateId: string;
  /** Set when the merge answered the match instead of moving it. */
  closed?: "same" | "different";
}

interface Moved {
  offers: string[];
  closed: { id: string; status: "checking" | "live" | "paused" | "draft" }[];
  keys: string[];
  saves: string[];
  comparisons: string[];
  droppedSaves: { accountId: string; savedAt: string }[];
  droppedComparisons: { accountId: string; slot: number }[];
  refs: Record<string, string[]>;
  /** The project that the kept record took from the merged one. */
  tookProject?: string;
  matches: Match[];
  submissions: { id: string; usedAt: string | null; compared: boolean }[];
  fromStatus: PropertyStatus;
  intoStatus: PropertyStatus;
}

/**
 * Offers before properties, each in the order of their ids: the order in which
 * evaluateOffer takes them, so that a merge and a check cannot wait for each other.
 */
async function lockAll(trx: Trx, ids: string[]) {
  await trx.selectFrom("offer").where("propertyId", "in", ids).select("id").orderBy("id").forUpdate().execute();
  return trx
    .selectFrom("property")
    .where("id", "in", ids)
    .select(["id", "status", "type", "projectId"])
    .orderBy("id")
    .forUpdate()
    .execute();
}

async function evaluateAll(trx: Trx, ids: string[]) {
  const offers = await trx
    .selectFrom("offer")
    .where("propertyId", "in", ids)
    .where("status", "in", ["checking", "live", "paused"])
    .select("id")
    .orderBy("id")
    .execute();
  for (const { id } of offers) await evaluateOffer(trx, id);
}

async function announceBoth(trx: Trx, ids: string[]) {
  for (const propertyId of ids) {
    await announce(trx, { type: "offer.changed", property: propertyId, data: { propertyId } });
  }
  await publicChanged(trx, ids);
}

const waitingFor = (trx: Trx, propertyId: string) =>
  trx
    .selectFrom("matchDecision")
    .where("outcome", "=", "waiting")
    .where((eb) => eb.or([eb("propertyId", "=", propertyId), eb("candidateId", "=", propertyId)]))
    .select(["id", "propertyId", "candidateId"])
    .orderBy("createdAt")
    .orderBy("id")
    .forUpdate()
    .execute();

/** The one without a public offer is held by the question, otherwise the newer one. */
async function heldFirst(trx: Trx, one: string, two: string): Promise<[string, string]> {
  const rows = await trx
    .selectFrom("property")
    .where("id", "in", [one, two])
    .select("id")
    .orderBy(sql`exists (select 1 from offer o where o.property_id = property.id and o.status = 'live')`)
    .orderBy("createdAt", "desc")
    .execute();
  return [rows[0]!.id, rows[1]!.id];
}

/** Waiting questions about the record that goes are asked about the one that stays, once. */
async function moveMatches(trx: Trx, from: string, into: string): Promise<Match[]> {
  const done: Match[] = [];
  for (const row of await waitingFor(trx, from)) {
    const other = row.propertyId === from ? row.candidateId : row.propertyId;
    const asked =
      other === into
        ? []
        : await trx
            .selectFrom("matchDecision")
            .where("outcome", "in", ["waiting", "different"])
            .where((eb) =>
              eb.or([
                eb.and([eb("propertyId", "=", into), eb("candidateId", "=", other)]),
                eb.and([eb("propertyId", "=", other), eb("candidateId", "=", into)]),
              ]),
            )
            .select("outcome")
            .execute();
    const closed =
      other === into || asked.length
        ? asked.some((match) => match.outcome === "different")
          ? "different"
          : "same"
        : undefined;
    if (closed) {
      await trx
        .updateTable("matchDecision")
        .set({ outcome: closed, decidedAt: now, reason: "joined: answered by the merge" })
        .where("id", "=", row.id)
        .execute();
    } else {
      const [propertyId, candidateId] = await heldFirst(trx, into, other);
      await trx.updateTable("matchDecision").set({ propertyId, candidateId }).where("id", "=", row.id).execute();
    }
    done.push({ ...row, closed });
  }
  return done;
}

async function restoreMatches(trx: Trx, matches: Match[], from: string, into: string) {
  for (const match of matches) {
    if (match.closed) {
      await trx
        .updateTable("matchDecision")
        .set({ outcome: "waiting", decidedAt: null, decidedBy: null, reason: null })
        .where("id", "=", match.id)
        .where("outcome", "=", match.closed)
        .where("reason", "like", "joined:%")
        .execute();
      continue;
    }
    const row = await trx
      .selectFrom("matchDecision")
      .where("id", "=", match.id)
      .select(["propertyId", "candidateId"])
      .executeTakeFirstOrThrow();
    // The other side may itself have moved since.
    const other = row.propertyId === into ? row.candidateId : row.candidateId === into ? row.propertyId : null;
    if (!other) continue;
    const [propertyId, candidateId] = match.propertyId === from ? [from, other] : [other, from];
    await trx.updateTable("matchDecision").set({ propertyId, candidateId }).where("id", "=", match.id).execute();
  }
}

async function moveRefs(trx: Trx, from: string, into: string) {
  const moved: Record<string, string[]> = {};
  for (const ref of REFS) {
    const column = sql.ref(ref.column);
    const { rows } = await sql<{ id: string }>`
      update ${sql.table(ref.table)} set ${column} = ${into} where ${column} = ${from}
      ${"subject" in ref ? sql`and subject_type = 'property'` : sql``} returning id`.execute(trx);
    moved[keyOf(ref)] = rows.map((row) => row.id);
  }
  return moved;
}

async function restoreRefs(trx: Trx, moved: Record<string, string[]>, from: string, into: string) {
  for (const ref of REFS) {
    const ids = moved[keyOf(ref)];
    if (!ids?.length) continue;
    const column = sql.ref(ref.column);
    await sql`update ${sql.table(ref.table)} set ${column} = ${from}
      where id = any(${ids}::uuid[]) and ${column} = ${into}`.execute(trx);
  }
}

/** One account keeps one bookmark and one place in its comparison. */
async function moveLists(trx: Trx, from: string, into: string) {
  const saves = await trx
    .updateTable("savedProperty")
    .set({ propertyId: into })
    .where("propertyId", "=", from)
    .where("accountId", "not in", (eb) =>
      eb.selectFrom("savedProperty").where("propertyId", "=", into).select("accountId"),
    )
    .returning("accountId")
    .execute();
  const droppedSaves = await trx
    .deleteFrom("savedProperty")
    .where("propertyId", "=", from)
    .returning(["accountId", sql<string>`saved_at::text`.as("savedAt")])
    .execute();
  const comparisons = await trx
    .updateTable("comparisonItem")
    .set({ propertyId: into })
    .where("propertyId", "=", from)
    .where("accountId", "not in", (eb) =>
      eb.selectFrom("comparisonItem").where("propertyId", "=", into).select("accountId"),
    )
    .returning("accountId")
    .execute();
  const droppedComparisons = await trx
    .deleteFrom("comparisonItem")
    .where("propertyId", "=", from)
    .returning(["accountId", "slot"])
    .execute();
  return {
    saves: saves.map((row) => row.accountId),
    droppedSaves,
    comparisons: comparisons.map((row) => row.accountId),
    droppedComparisons,
  };
}

async function restoreLists(trx: Trx, moved: Moved, from: string, into: string) {
  for (const [table, accounts] of [
    ["savedProperty", moved.saves],
    ["comparisonItem", moved.comparisons],
  ] as const) {
    if (!accounts.length) continue;
    await trx
      .updateTable(table)
      .set({ propertyId: from })
      .where("propertyId", "=", into)
      .where("accountId", "in", accounts)
      .execute();
  }
  for (const { accountId, savedAt } of moved.droppedSaves) {
    await trx
      .insertInto("savedProperty")
      .values({ accountId, propertyId: from, savedAt: sql<Date>`${savedAt}::timestamptz` })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }
  // The old slot if it is still free, otherwise another one, otherwise the comparison is full.
  for (const { accountId, slot } of moved.droppedComparisons) {
    await sql`insert into comparison_item (account_id, slot, property_id)
      select ${accountId}::uuid, s, ${from}::uuid from generate_series(1, 4) s
      where not exists (select 1 from comparison_item c
        where c.account_id = ${accountId}::uuid and (c.slot = s or c.property_id = ${from}::uuid))
      order by s <> ${slot}::int, s limit 1`.execute(trx);
  }
}

/**
 * What each seller said moves with their offer. The mark of the public facts stays
 * with the record that stays, and a merge alone never changes what that one shows.
 */
async function moveSubmissions(trx: Trx, from: string, into: string): Promise<Moved["submissions"]> {
  const rows = await trx
    .selectFrom("propertySubmission")
    .where("propertyId", "=", from)
    .select(["id", sql<string | null>`used_at::text`.as("usedAt"), sql<boolean>`facts ? 'compared'`.as("compared")])
    .forUpdate()
    .execute();
  await trx
    .updateTable("propertySubmission")
    .set({
      propertyId: into,
      usedAt: null,
      facts: sql`case when used_at is null then facts else facts || '{"compared": true}' end`,
    })
    .where("propertyId", "=", from)
    .execute();
  return rows;
}

async function restoreSubmissions(trx: Trx, moved: Moved, from: string, into: string) {
  for (const { id, usedAt, compared } of moved.submissions) {
    await trx
      .updateTable("propertySubmission")
      .set({
        propertyId: from,
        usedAt: sql<Date | null>`${usedAt}::timestamptz`,
        ...(!compared && { facts: sql`facts - 'compared'` }),
      })
      .where("id", "=", id)
      .execute();
  }
  // Said while the two were one, about an offer that goes back.
  if (!moved.offers.length) return;
  await trx
    .updateTable("propertySubmission")
    .set({ propertyId: from })
    .where("propertyId", "=", into)
    .where("offerId", "in", moved.offers)
    .execute();
}

/** Joins two records of one place. Chats and visits hang on offers, so they move with them. */
export const mergeProperties = bySystem(merge);
async function merge(trx: Trx, from: string, into: string, approvalId: string, actor: string) {
  const others = (await waitingFor(trx, from)).flatMap((row) => [row.propertyId, row.candidateId]);
  const rows = await lockAll(trx, [...new Set([from, into, ...others])]);
  const old = rows.find((row) => row.id === from);
  const kept = rows.find((row) => row.id === into);
  if (!old || !kept || old.status === "merged" || kept.status === "merged") throw new AppError("WRONG_STEP");

  // Before the offers move, so that "has a public offer" speaks of each record as it was.
  const matches = await moveMatches(trx, from, into);

  const offers = await trx
    .selectFrom("offer")
    .where("propertyId", "in", [from, into])
    .select(["id", "propertyId", "sellerId", "intent", "status"])
    .orderBy("id")
    .execute();
  const open = (status: string): status is Moved["closed"][number]["status"] =>
    ["draft", "checking", "live", "paused"].includes(status);
  const closed: Moved["closed"] = [];
  const movedOffers: string[] = [];
  for (const offer of offers.filter((row) => row.propertyId === from)) {
    const twin = offers.some(
      (other) =>
        other.propertyId === into &&
        other.sellerId === offer.sellerId &&
        other.intent === offer.intent &&
        open(other.status),
    );
    // One seller keeps one open offer: the one already on the surviving record.
    if (twin && open(offer.status)) closed.push({ id: offer.id, status: offer.status });
    await trx
      .updateTable("offer")
      .set({
        propertyId: into,
        updatedAt: now,
        ...(twin && open(offer.status) && { status: "closed", closedReason: "merged" }),
      })
      .where("id", "=", offer.id)
      .execute();
    movedOffers.push(offer.id);
  }

  const keys = await trx
    .updateTable("propertyIdentity")
    .set({ propertyId: into })
    .where("propertyId", "=", from)
    // A number that both hold stays behind: a record holds it once, and a merged one is not searched.
    .where("key", "not in", (eb) => eb.selectFrom("propertyIdentity").where("propertyId", "=", into).select("key"))
    .returning("key")
    .execute();
  const moved: Moved = {
    offers: movedOffers,
    closed,
    keys: keys.map((row) => row.key),
    ...(await moveLists(trx, from, into)),
    refs: await moveRefs(trx, from, into),
    matches,
    submissions: await moveSubmissions(trx, from, into),
    fromStatus: old.status,
    intoStatus: kept.status,
  };
  // Only a flat or shop can be in a project.
  if (old.projectId && !kept.projectId && UNITS.has(kept.type) && old.projectId !== into) {
    await trx.updateTable("property").set({ projectId: old.projectId }).where("id", "=", into).execute();
    moved.tookProject = old.projectId;
  }

  await trx
    .updateTable("property")
    .set((eb) => ({ status: "merged", mergedInto: into, updatedAt: now, version: eb("version", "+", 1) }))
    .where("id", "=", from)
    .execute();
  // Joining must not lift a freeze.
  if (old.status === "frozen" && kept.status !== "frozen") {
    await trx.updateTable("property").set({ status: "frozen", updatedAt: now }).where("id", "=", into).execute();
  }
  const { id } = await trx
    .insertInto("propertyMerge")
    .values({ fromProperty: from, intoProperty: into, approvalId, moved: JSON.stringify(moved) })
    .returning("id")
    .executeTakeFirstOrThrow();
  await audit(trx, actor, "property.merge", { type: "property", id: from }, null, { into, mergeId: id });
  await evaluateAll(trx, [...new Set([from, into, ...others])]);
  await announceBoth(trx, [from, into]);
  return id;
}

/** A merge can be separated while the record that stayed has not itself been merged since. */
export async function separable(trx: Trx, mergeId: string) {
  const merge = await trx
    .selectFrom("propertyMerge")
    .innerJoin("property", "property.id", "propertyMerge.intoProperty")
    .where("propertyMerge.id", "=", mergeId)
    .where("propertyMerge.undoneAt", "is", null)
    .where("property.status", "!=", "merged")
    .selectAll("propertyMerge")
    .forUpdate("propertyMerge")
    .executeTakeFirst();
  if (!merge) throw new AppError("WRONG_STEP");
  return merge;
}

/** Staff who froze or released the joined record since have the last word on it. */
async function staffSaid(trx: Trx, propertyId: string, mergeId: string) {
  const row = await trx
    .selectFrom("auditEvent")
    .where("subjectType", "=", "property")
    .where("subjectId", "=", propertyId)
    .where("action", "in", ["property.freeze", "property.release"])
    .where("actorId", "is not", null)
    .where("recordedAt", ">", (eb) => eb.selectFrom("propertyMerge").where("id", "=", mergeId).select("createdAt"))
    .select("id")
    .limit(1)
    .executeTakeFirst();
  return Boolean(row);
}

export const undoMerge = bySystem(unmerge);
async function unmerge(trx: Trx, mergeId: string, actor: string) {
  const merge = await separable(trx, mergeId);
  const { fromProperty: from, intoProperty: into } = merge;
  const moved = merge.moved as unknown as Moved;
  const involved = [...new Set([from, into, ...moved.matches.flatMap((row) => [row.propertyId, row.candidateId])])];
  await lockAll(trx, involved);

  await trx
    .updateTable("property")
    .set((eb) => ({
      status: moved.fromStatus,
      mergedInto: null,
      updatedAt: now,
      version: eb("version", "+", 1),
    }))
    .where("id", "=", from)
    .execute();
  if (!(await staffSaid(trx, into, mergeId))) {
    await trx
      .updateTable("property")
      .set({ status: moved.intoStatus, updatedAt: now })
      .where("id", "=", into)
      .execute();
  }
  if (moved.tookProject) {
    await trx.updateTable("property").set({ projectId: null }).where("id", "=", into).execute();
  }
  if (moved.offers.length) {
    await trx.updateTable("offer").set({ propertyId: from, updatedAt: now }).where("id", "in", moved.offers).execute();
  }
  for (const { id, status } of moved.closed) {
    await trx
      .updateTable("offer")
      .set({ status: status === "live" ? "checking" : status, closedReason: null })
      .where("id", "=", id)
      .where("closedReason", "=", "merged")
      .execute();
  }
  if (moved.keys.length) {
    await trx
      .updateTable("propertyIdentity")
      .set({ propertyId: from })
      .where("propertyId", "=", into)
      .where("key", "in", moved.keys)
      .execute();
  }
  await restoreLists(trx, moved, from, into);
  await restoreRefs(trx, moved.refs, from, into);
  await restoreMatches(trx, moved.matches, from, into);
  await restoreSubmissions(trx, moved, from, into);
  // The reviewers now say that these are two places.
  await trx
    .updateTable("matchDecision")
    .set({ outcome: "different" })
    .where("id", "=", (eb) => eb.selectFrom("staffApproval").where("id", "=", merge.approvalId).select("subjectId"))
    .execute();
  await trx.updateTable("propertyMerge").set({ undoneAt: now }).where("id", "=", mergeId).execute();
  await audit(trx, actor, "property.unmerge", { type: "property", id: from }, null, { from: into, mergeId });
  await evaluateAll(trx, involved);
  await announceBoth(trx, [from, into]);
}
