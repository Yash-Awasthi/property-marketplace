import { audit } from "./audit.ts";
import { now, type Trx } from "./db.ts";
import { AppError } from "./errors.ts";
import { evaluateOffer } from "./publishing.ts";

interface Moved {
  offers: string[];
  closed: { id: string; status: "checking" | "live" | "paused" | "draft" }[];
  keys: string[];
  saves: string[];
  comparisons: string[];
}

/** Joins two records of one place. Chats and visits hang on offers, so they move with them. */
export async function mergeProperties(trx: Trx, from: string, into: string, approvalId: string, actor: string) {
  const rows = await trx
    .selectFrom("property")
    .where("id", "in", [from, into])
    .orderBy("id")
    .select(["id", "status"])
    .forUpdate()
    .execute();
  if (rows.length !== 2 || rows.some((row) => row.status === "merged")) throw new AppError("WRONG_STEP");

  const offers = await trx
    .selectFrom("offer")
    .where("propertyId", "in", [from, into])
    .select(["id", "propertyId", "sellerId", "intent", "status"])
    .orderBy("id")
    .forUpdate()
    .execute();
  const open = (status: string): status is Moved["closed"][number]["status"] =>
    ["draft", "checking", "live", "paused"].includes(status);
  const moved: Moved = { offers: [], closed: [], keys: [], saves: [], comparisons: [] };
  for (const offer of offers.filter((row) => row.propertyId === from)) {
    const twin = offers.some(
      (other) =>
        other.propertyId === into &&
        other.sellerId === offer.sellerId &&
        other.intent === offer.intent &&
        open(other.status),
    );
    // One seller keeps one open offer: the one already on the surviving record.
    if (twin && open(offer.status)) moved.closed.push({ id: offer.id, status: offer.status });
    await trx
      .updateTable("offer")
      .set({
        propertyId: into,
        updatedAt: now,
        ...(twin && open(offer.status) && { status: "closed", closedReason: "merged" }),
      })
      .where("id", "=", offer.id)
      .execute();
    moved.offers.push(offer.id);
  }

  const keys = await trx
    .updateTable("propertyIdentity")
    .set({ propertyId: into })
    .where("propertyId", "=", from)
    .returning("key")
    .execute();
  moved.keys = keys.map((row) => row.key);
  for (const [table, list] of [
    ["savedProperty", "saves"],
    ["comparisonItem", "comparisons"],
  ] as const) {
    const changed = await trx
      .updateTable(table)
      .set({ propertyId: into })
      .where("propertyId", "=", from)
      .where("accountId", "not in", (eb) => eb.selectFrom(table).where("propertyId", "=", into).select("accountId"))
      .returning("accountId")
      .execute();
    moved[list] = changed.map((row) => row.accountId);
  }

  await trx
    .updateTable("property")
    .set((eb) => ({ status: "merged", mergedInto: into, updatedAt: now, version: eb("version", "+", 1) }))
    .where("id", "=", from)
    .execute();
  const { id } = await trx
    .insertInto("propertyMerge")
    .values({ fromProperty: from, intoProperty: into, approvalId, moved: JSON.stringify(moved) })
    .returning("id")
    .executeTakeFirstOrThrow();
  await audit(trx, actor, "property.merge", { type: "property", id: from }, null, { into, mergeId: id });
  for (const offerId of moved.offers) await evaluateOffer(trx, offerId);
  return id;
}

export async function undoMerge(trx: Trx, mergeId: string, actor: string) {
  const merge = await trx
    .selectFrom("propertyMerge")
    .where("id", "=", mergeId)
    .where("undoneAt", "is", null)
    .selectAll()
    .forUpdate()
    .executeTakeFirst();
  if (!merge) throw new AppError("WRONG_STEP");
  const { fromProperty: from, intoProperty: into } = merge;
  const moved = merge.moved as unknown as Moved;

  await trx
    .updateTable("property")
    .set({ status: "open", mergedInto: null, updatedAt: now })
    .where("id", "=", from)
    .execute();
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
    await trx.updateTable("propertyIdentity").set({ propertyId: from }).where("key", "in", moved.keys).execute();
  }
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
  await trx.updateTable("propertyMerge").set({ undoneAt: now }).where("id", "=", mergeId).execute();
  await audit(trx, actor, "property.unmerge", { type: "property", id: from }, null, { from: into, mergeId });
  for (const offerId of moved.offers) await evaluateOffer(trx, offerId);
}
