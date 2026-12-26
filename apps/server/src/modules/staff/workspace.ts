import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, type Person, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { sellerChanged } from "../../public-change.ts";
import { BY_STAFF, evaluateOffer, setStatus } from "../../publishing.ts";
import { rulesFor } from "../../state-rules.ts";
import { type AfterCommit, bringBackMedia, hideMedia, removeMedia } from "../../take-down.ts";
import { aboutReader, refuseOwnCase } from "./shared.ts";

/** The website has the words for each, and the person concerned reads them. */
const CODES = [
  "not_real",
  "wrong_facts",
  "no_right",
  "copied",
  "fraud",
  "harassment",
  "discrimination",
  "private_details",
  "unsuitable",
  "legal_order",
  "payment_requests",
  "asked_by_person",
  "mistake",
  "other",
] as const;

const act = <const A extends readonly [string, ...string[]]>(actions: A) =>
  z.object({ action: z.enum(actions), reason: z.enum(CODES), note: z.string().trim().max(1000).optional() });

const OPEN = ["checking", "live", "paused"] as const;
/** The decisions that can be appealed, and the ones that take them back. */
const APPEALABLE = [
  "media.hide",
  "media.remove",
  "review.hide",
  "locality_review.hide",
  "offer.pause",
  "property.freeze",
];
const UNDONE = ["media.show", "review.show", "locality_review.show", "offer.resume", "property.release"];

const among = (ids: string[]) => sql<string>`any(${ids}::uuid[])`;

interface Decision {
  action: string;
  type: "media" | "review" | "locality_review" | "offer" | "property";
  id: string;
  code: string;
  /** Who is told, and may appeal. */
  told: string[];
  note?: string | undefined;
  propertyId?: string;
  placeId?: string;
}

async function record(trx: Trx, person: Person, { action, type, id, code, told, note, ...about }: Decision) {
  await audit(trx, person.id, action, { type, id }, code, { told, note, ...about });
  if (!UNDONE.includes(action)) return;
  for (const accountId of told) {
    await notify(trx, accountId, "offers", "decision_undone", `undone:${id}:${Date.now()}`, about);
  }
}

/**
 * Finds the property of a property, an offer or a file, and follows merged ones. The chat of a review is hidden
 * from staff, so a review leads to the newest property of the seller, whose page lists all reviews of that seller.
 */
async function propertyOf(trx: Trx, id: string) {
  const { rows } = await sql<{ id: string | null }>`select coalesce(
    (select id from property where id = ${id}),
    (select property_id from offer where id = ${id}),
    (select o.property_id from media m join offer o on o.id = m.offer_id where m.id = ${id}),
    (select o.property_id from review v join offer o on o.seller_id = v.subject_id where v.id = ${id}
      order by o.status = 'live' desc, o.created_at desc limit 1)
  ) as id`.execute(trx);
  let next = rows[0]?.id;
  while (next) {
    const property = await trx
      .selectFrom("property")
      .innerJoin("locality", "locality.id", "property.localityId")
      .where("property.id", "=", next)
      .select([
        "property.id",
        "property.type",
        "property.status",
        "property.mergedInto",
        "property.typedAddress",
        "property.projectName",
        "property.pinCode",
        "property.latitude",
        "property.longitude",
        "property.locationFrom",
        "property.areaSqft",
        "property.bedrooms",
        "property.details",
        "property.boundaryGeojson",
        "property.stateCode",
        "property.updatedAt",
        "locality.id as localityId",
        "locality.nameEn",
        "locality.nameHi",
        "locality.district",
      ])
      .executeTakeFirstOrThrow();
    if (!property.mergedInto) return property;
    next = property.mergedInto;
  }
  throw new AppError("NOT_FOUND");
}

async function offersOf(trx: Trx, property: Awaited<ReturnType<typeof propertyOf>>) {
  const offers = await trx
    .selectFrom("offer")
    .innerJoin("account", "account.id", "offer.sellerId")
    .where("offer.propertyId", "=", property.id)
    .selectAll("offer")
    .select(["account.displayName as sellerName", "account.status as sellerStatus"])
    .orderBy("offer.createdAt")
    .execute();
  const ids = among(offers.map((offer) => offer.id));
  const media = await trx
    .selectFrom("media")
    .where("offerId", "=", ids)
    .select([
      "id",
      "offerId",
      "kind",
      "state",
      "variants",
      "publicKey",
      "hostedUrl",
      "altered",
      "label",
      "hotspots",
      "position",
      "bytes",
      "uploadedBytes",
      "rejectedReason",
      "hiddenUntil",
      "hiddenReason",
      "addedBy",
    ])
    .orderBy("position")
    .orderBy("id")
    .execute();
  const checks = await trx
    .selectFrom("offerCheck")
    .where("offerId", "=", ids)
    .select(["offerId", "kind", "result", "reason", "decidedBy", "expiresAt", "updatedAt"])
    .execute();
  const authority = await trx
    .selectFrom("authority")
    .where("offerId", "=", ids)
    .select(["id", "offerId", "kind", "result", "note", "expiresAt", "revokedAt", "createdAt"])
    .orderBy("createdAt")
    .execute();
  const papers = await trx
    .selectFrom("offerPaper")
    .where("offerId", "=", ids)
    .select(["id", "offerId", "kind", "result", "note", "revokedAt", "createdAt"])
    .orderBy("createdAt")
    .execute();
  const activity = await trx
    .selectFrom("offerDay")
    .where("offerId", "=", ids)
    .where("day", ">", sql<string>`current_date - 30`)
    .groupBy("offerId")
    .select(["offerId", sql<number>`sum(views)::int`.as("views"), sql<number>`sum(contacts)::int`.as("contacts")])
    .execute();
  const set = await rulesFor(trx, property.stateCode);
  const wanted = property.type === "plot" || property.type === "farmland" ? "land" : "building";
  const listed = (set?.rules.papers ?? []).filter((paper) => paper.for === wanted);
  const { type, typedAddress, areaSqft, latitude, longitude, pinCode, stateCode } = property;
  const items = offers.map((offer) => {
    const own = <T extends { offerId: string }>(rows: T[]) => rows.filter((row) => row.offerId === offer.id);
    const seen = own(activity)[0];
    return {
      ...offer,
      type,
      typedAddress,
      areaSqft,
      latitude,
      longitude,
      pinCode,
      stateCode,
      propertyStatus: property.status,
      checks: own(checks),
      media: own(media),
      authority: own(authority),
      papers: own(papers),
      checklist: listed.map(({ kind, en, hi }) => {
        const last = own(papers).findLast((paper) => paper.kind === kind);
        return { kind, en, hi, result: last?.result ?? null, note: last?.note ?? null };
      }),
      missing: [] as string[],
      last30Days: { views: seen?.views ?? 0, contacts: seen?.contacts ?? 0 },
    };
  });
  return { items, media };
}

async function workspaceOf(trx: Trx, id: string) {
  const property = await propertyOf(trx, id);
  const { items: offers, media } = await offersOf(trx, property);
  const sellers = [...new Set(offers.map((offer) => offer.sellerId))];
  const verifications = await trx
    .selectFrom("verification")
    .where("accountId", "=", among(sellers))
    .select(["id", "accountId", "kind", "result", "expiresAt", "revokedAt", "createdAt"])
    .orderBy("createdAt")
    .execute();
  const reviews = await trx
    .selectFrom("review")
    .innerJoin("account", "account.id", "review.authorId")
    .where("review.subjectId", "=", among(sellers))
    .select([
      "review.id",
      "review.subjectId",
      "review.authorId",
      "account.displayName as author",
      "review.rating",
      "review.body",
      "review.reply",
      "review.hiddenReason",
      "review.createdAt",
    ])
    .orderBy("review.createdAt", "desc")
    .execute();
  const merged = await trx.selectFrom("property").where("mergedInto", "=", property.id).select("id").execute();
  const places = [property.id, ...merged.map((row) => row.id)];
  // A removed file has no row left, only what was written about it.
  const gone = await trx
    .selectFrom("auditEvent")
    .where("subjectType", "=", "media")
    .where(sql<string>`details ->> 'propertyId'`, "=", sql<string>`any(${places}::text[])`)
    .select("subjectId")
    .execute();
  const things = [
    ...gone.flatMap((row) => row.subjectId ?? []),
    ...places,
    ...offers.map((offer) => offer.id),
    ...media.map((file) => file.id),
    ...reviews.map((review) => review.id),
  ];
  const complaints = await trx
    .selectFrom("complaint")
    .where("subjectId", "=", among([...things, ...sellers]))
    .where(sql<boolean>`not ${aboutReader}`)
    .select([
      "id",
      "number",
      "category",
      "subjectType",
      "subjectId",
      "description",
      "createdAt",
      "resolveBy",
      "resolvedAt",
      "outcome",
    ])
    .orderBy("createdAt", "desc")
    .execute();
  const corrections = await trx
    .selectFrom("propertyCorrection")
    .where("propertyId", "=", among(places))
    .select(["id", "proposed", "reason", "result", "note", "createdAt"])
    .orderBy("createdAt", "desc")
    .execute();
  const history = await trx
    .selectFrom("propertyChange")
    .where("propertyId", "=", among(places))
    .select(["before", "after", "recordedAt"])
    .orderBy("id", "desc")
    .execute();
  const offerIds = offers.map((offer) => offer.id);
  const offerHistory = await trx
    .selectFrom("offerEvent")
    .where("offerId", "=", sql<string>`any(${offerIds}::uuid[])`)
    .select(["offerId", "fromStatus", "toStatus", "recordedAt"])
    .orderBy("id", "desc")
    .execute();
  const audited = [...things, ...complaints.map((complaint) => complaint.id)];
  const rows = await trx
    .selectFrom("auditEvent")
    .leftJoin("account", "account.id", "auditEvent.actorId")
    .where("auditEvent.subjectId", "=", among(audited))
    .select([
      "auditEvent.action",
      "account.displayName as actor",
      "auditEvent.reason",
      "auditEvent.subjectType",
      "auditEvent.subjectId",
      "auditEvent.details",
      "auditEvent.recordedAt",
    ])
    .orderBy("auditEvent.id", "desc")
    .limit(500)
    .execute();
  const keys = await trx
    .selectFrom("propertyIdentity")
    .where("propertyId", "=", property.id)
    .where("kind", "in", ["ulpin", "rera_project"])
    .select(["kind", "key"])
    .execute();
  const { identity } = property.details as { identity?: Record<string, string | undefined> };
  return {
    property: {
      ...property,
      identity: {
        ...identity,
        ulpin: keys.find((key) => key.kind === "ulpin")?.key.split("|")[1],
        reraNumber: keys.find((key) => key.kind === "rera_project")?.key.split("|")[2],
      },
      frozen: property.status === "frozen",
      available: offers.some((offer) => offer.status === "live"),
    },
    offers,
    media,
    verifications,
    reviews,
    complaints,
    corrections,
    history,
    offerHistory,
    audit: rows,
  };
}

/** Runs the change, then the work on the files. A repeated request finds the work done. */
async function changeFiles<T>(
  request: FastifyRequest,
  work: (trx: Trx, person: Person) => Promise<[T, AfterCommit | null]>,
): Promise<T> {
  let after: AfterCommit | null = null;
  const body = await change(request, async (trx, person) => {
    const [answer, files] = await work(trx, person);
    after = files;
    return answer;
  });
  await (after as AfterCommit | null)?.();
  return body;
}

type Act<A extends string> = { action: A; reason: (typeof CODES)[number]; note?: string | undefined };

async function actOnFile(
  trx: Trx,
  person: Person,
  id: string,
  body: Act<"hide" | "remove" | "show">,
): Promise<[{ done: string }, AfterCommit]> {
  const file = await trx
    .selectFrom("media")
    .innerJoin("offer", "offer.id", "media.offerId")
    .where("media.id", "=", id)
    .select(["media.offerId", "media.rejectedReason", "offer.sellerId", "offer.propertyId"])
    .forUpdate("media")
    .executeTakeFirst();
  if (!file) throw new AppError("NOT_FOUND");
  await refuseOwnCase(trx, person, file.sellerId, file.propertyId);
  // What a legal order keeps is left alone.
  if (["kept_aside", "removed_by_order"].includes(file.rejectedReason ?? "")) throw new AppError("WRONG_STEP");

  let files: AfterCommit;
  if (body.action === "show") files = await bringBackMedia(trx, id);
  else if (body.action === "hide") files = await hideMedia(trx, id, { by: person.id, reason: body.reason });
  else {
    files = await removeMedia(trx, id);
    await notify(trx, file.sellerId, "offers", "photo_hidden", `removed:${id}`, { offerId: file.offerId });
  }
  await record(trx, person, {
    action: `media.${body.action}`,
    type: "media",
    id,
    code: body.reason,
    note: body.note,
    told: [file.sellerId],
    propertyId: file.propertyId,
  });
  return [{ done: body.action }, files];
}

/** What an order removed stays away, whoever hid it before and whatever an appeal says. */
async function refuseOrdered(trx: Trx, id: string) {
  const order = await asSystem(() =>
    trx
      .selectFrom("legalOrder")
      .where("subjectId", "=", id)
      .where("action", "=", "removed")
      .select("id")
      .limit(1)
      .executeTakeFirst(),
  );
  if (order) throw new AppError("WRONG_STEP");
}

async function actOnReview(trx: Trx, person: Person, id: string, body: Act<"hide" | "show">) {
  const review = await trx
    .selectFrom("review")
    .where("id", "=", id)
    .select(["authorId", "subjectId", "hiddenReason"])
    .forUpdate()
    .executeTakeFirst();
  if (!review) throw new AppError("NOT_FOUND");
  await refuseOwnCase(trx, person, review.authorId);
  await refuseOwnCase(trx, person, review.subjectId);
  const hide = body.action === "hide";
  if (hide === (review.hiddenReason !== null)) throw new AppError("WRONG_STEP");
  if (!hide) await refuseOrdered(trx, id);
  await trx
    .updateTable("review")
    .set({
      hiddenReason: hide ? body.reason : null,
      hiddenAt: hide ? now : null,
      hiddenBy: hide ? person.id : null,
    })
    .where("id", "=", id)
    .execute();
  await sellerChanged(trx, review.subjectId);
  if (hide) {
    await notify(trx, review.authorId, "offers", "review_hidden", `review:${id}:${Date.now()}`, { reviewId: id });
  }
  await record(trx, person, {
    action: `review.${body.action}`,
    type: "review",
    id,
    code: body.reason,
    note: body.note,
    told: [review.authorId],
  });
  return { done: body.action };
}

async function actOnPlaceReview(trx: Trx, person: Person, id: string, body: Act<"hide" | "show">) {
  const review = await trx
    .selectFrom("localityReview")
    .where("id", "=", id)
    .select(["authorId", "localityId", "state"])
    .forUpdate()
    .executeTakeFirst();
  if (!review) throw new AppError("NOT_FOUND");
  await refuseOwnCase(trx, person, review.authorId);
  const hide = body.action === "hide";
  if (review.state === (hide ? "hidden" : "shown")) throw new AppError("WRONG_STEP");
  if (!hide) await refuseOrdered(trx, id);
  await trx
    .updateTable("localityReview")
    .set({
      state: hide ? "hidden" : "shown",
      hiddenReason: hide ? body.reason : null,
      decidedBy: person.id,
      decidedAt: now,
    })
    .where("id", "=", id)
    .execute();
  const placeId = review.localityId;
  if (hide) {
    await notify(trx, review.authorId, "offers", "place_review_hidden", `place-review:${id}:${Date.now()}`, {
      placeId,
      reason: body.reason,
    });
  }
  // Letting a waiting review through takes no decision back.
  const action = !hide && review.state === "waiting" ? "approve" : body.action;
  await record(trx, person, {
    action: `locality_review.${action}`,
    type: "locality_review",
    id,
    code: body.reason,
    note: body.note,
    told: [review.authorId],
    placeId,
  });
  return { done: body.action };
}

function fileActions(app: FastifyInstance) {
  app.post("/staff/media/:id/action", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = act(["hide", "remove", "show"]).parse(request.body);
    return changeFiles(request, (trx, person) => actOnFile(trx, person, id, body));
  });
}

function reviewActions(app: FastifyInstance) {
  app.post("/staff/reviews/:id/action", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = act(["hide", "show"]).parse(request.body);
    return change(request, (trx, person) => actOnReview(trx, person, id, body));
  });
}

/** A review of a place belongs to no property, so it has its own page for staff. */
function placeReviewActions(app: FastifyInstance) {
  app.get("/staff/place-reviews/:id", async (request) => {
    staff(request, "reviewer", "support");
    const { id } = idParam.parse(request.params);
    const review = await app.db
      .selectFrom("localityReview")
      .innerJoin("account", "account.id", "localityReview.authorId")
      .innerJoin("locality", "locality.id", "localityReview.localityId")
      .where("localityReview.id", "=", id)
      .select([
        "localityReview.id",
        "localityReview.localityId",
        "localityReview.body",
        "localityReview.state",
        "localityReview.hiddenReason",
        "account.displayName as author",
        "locality.nameEn",
        "locality.nameHi",
      ])
      .executeTakeFirst();
    if (!review) throw new AppError("NOT_FOUND");
    return review;
  });

  app.post("/staff/place-reviews/:id/action", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = act(["hide", "show"]).parse(request.body);
    return change(request, (trx, person) => actOnPlaceReview(trx, person, id, body));
  });
}

async function actOnOffer(trx: Trx, person: Person, id: string, body: Act<"pause" | "resume" | "remove">) {
  const offer = await trx
    .selectFrom("offer")
    .where("id", "=", id)
    .select(["sellerId", "propertyId", "status", "staffHold"])
    .forUpdate()
    .executeTakeFirst();
  if (!offer) throw new AppError("NOT_FOUND");
  await refuseOwnCase(trx, person, offer.sellerId, offer.propertyId);
  // The hold stays when the seller closes the offer, and can be lifted there too.
  const paused = offer.staffHold !== null;
  const open = (OPEN as readonly string[]).includes(offer.status);
  if (body.action === "resume" ? !paused : !open || (body.action === "pause" && paused)) {
    throw new AppError("WRONG_STEP");
  }
  const data = { offerId: id, reason: body.reason };

  if (body.action === "remove") {
    await setStatus(trx, id, "removed", body.reason);
    await notify(trx, offer.sellerId, "offers", "offer_removed", `removed:${id}`, data);
  } else if (body.action === "pause") {
    await setStatus(trx, id, "paused", BY_STAFF + body.reason);
    await notify(trx, offer.sellerId, "offers", "offer_hidden", `paused:${id}:${Date.now()}`, {
      ...data,
      check: "paused_by_staff",
    });
  } else {
    await trx.updateTable("offer").set({ staffHold: null }).where("id", "=", id).execute();
    if (offer.status === "paused") {
      await setStatus(trx, id, "checking");
      await evaluateOffer(trx, id);
    }
  }
  // The appeal of a removed offer looks for this action by its name.
  await record(trx, person, {
    action: `offer.${body.action}`,
    type: "offer",
    id,
    code: body.reason,
    note: body.note,
    told: [offer.sellerId],
    propertyId: offer.propertyId,
  });
  const { status } = await trx.selectFrom("offer").where("id", "=", id).select("status").executeTakeFirstOrThrow();
  return { status };
}

function offerActions(app: FastifyInstance) {
  app.post("/staff/offers/:id/action", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = act(["pause", "resume", "remove"]).parse(request.body);
    return change(request, (trx, person) => actOnOffer(trx, person, id, body));
  });
}

async function actOnProperty(trx: Trx, person: Person, id: string, body: Act<"freeze" | "release">) {
  // Offers before the property, in the order the checks lock them.
  const offers = await trx
    .selectFrom("offer")
    .where("propertyId", "=", id)
    .where("status", "in", [...OPEN])
    .select(["id", "sellerId"])
    .orderBy("id")
    .forUpdate()
    .execute();
  const property = await trx
    .selectFrom("property")
    .where("id", "=", id)
    .select("status")
    .forUpdate()
    .executeTakeFirst();
  if (!property) throw new AppError("NOT_FOUND");
  await refuseOwnCase(trx, person, null, id);
  const freeze = body.action === "freeze";
  if (property.status !== (freeze ? "open" : "frozen")) throw new AppError("WRONG_STEP");
  const status = freeze ? "frozen" : "open";
  await trx.updateTable("property").set({ status, updatedAt: now }).where("id", "=", id).execute();

  if (!freeze && offers.length) {
    // Without this decision two proven owners would freeze it again at once.
    const decided = { result: "passed" as const, reason: body.reason, decidedBy: person.id, evidence: null };
    await trx
      .insertInto("offerCheck")
      .values(offers.map((offer) => ({ offerId: offer.id, kind: "dispute", decidedAt: now, ...decided })))
      .onConflict((conflict) =>
        conflict.columns(["offerId", "kind"]).doUpdateSet({ ...decided, decidedAt: now, updatedAt: now }),
      )
      .execute();
  }
  for (const offer of offers) await evaluateOffer(trx, offer.id);
  const sellers = [...new Set(offers.map((offer) => offer.sellerId))];
  if (freeze) {
    for (const seller of sellers) {
      await notify(trx, seller, "offers", "property_paused", `freeze:${id}:${Date.now()}`, { propertyId: id });
    }
  }
  await record(trx, person, {
    action: `property.${body.action}`,
    type: "property",
    id,
    code: body.reason,
    note: body.note,
    told: sellers,
  });
  return { status };
}

function propertyActions(app: FastifyInstance) {
  app.post("/staff/properties/:id/action", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = act(["freeze", "release"]).parse(request.body);
    return change(request, (trx, person) => actOnProperty(trx, person, id, body));
  });
}

/**
 * Takes a decision back after a second reviewer changed it, unless that was done already. What was deleted, closed
 * or removed by an order since then stays as it is, and the second answer counts all the same.
 */
export async function undoDecision(
  trx: Trx,
  person: Person,
  about: string,
  id: string,
  note: string,
): Promise<AfterCommit | null> {
  const last = await lastDecision(trx, id);
  if (!last || UNDONE.includes(last.action)) return null;
  const body = { reason: "mistake" as const, note };
  try {
    if (about === "media.hide") return (await actOnFile(trx, person, id, { ...body, action: "show" }))[1];
    if (about === "review.hide") await actOnReview(trx, person, id, { ...body, action: "show" });
    if (about === "locality_review.hide") await actOnPlaceReview(trx, person, id, { ...body, action: "show" });
    if (about === "property.freeze") await actOnProperty(trx, person, id, { ...body, action: "release" });
    if (about === "offer.pause") await actOnOffer(trx, person, id, { ...body, action: "resume" });
  } catch (error) {
    // Both are said before anything is written.
    if (!(error instanceof AppError && ["NOT_FOUND", "WRONG_STEP"].includes(error.code))) throw error;
  }
  return null;
}

/** Whether the decision that this appeal is about was taken back, by its answer or before it. */
export async function wasUndone(trx: Trx, complaintId: string): Promise<boolean> {
  const { rows } = await asSystem(() =>
    sql`select 1 from complaint c join complaint_appeal a on a.complaint_id = c.id
      join audit_event e on e.subject_id = c.subject_id and e.recorded_at between c.created_at and a.decided_at
      where c.id = ${complaintId} and e.action = any(${UNDONE}::text[]) limit 1`.execute(trx),
  );
  return rows.length > 0;
}

const lastDecision = (trx: Trx, id: string) =>
  asSystem(() =>
    trx
      .selectFrom("auditEvent")
      .where("subjectId", "=", id)
      .where("action", "in", [...APPEALABLE, ...UNDONE])
      .orderBy("id", "desc")
      .select(["action", "actorId", "subjectType", "reason", "details", "recordedAt"])
      .executeTakeFirst(),
  );

/**
 * A decision made here has no report to appeal, so one is opened with the decision
 * in it, and a second reviewer answers. A removed offer has its own route.
 */
function appealDecisions(app: FastifyInstance) {
  app.post("/decisions/:id/appeal", { config: { who: "appeal" } }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason: z.string().trim().min(10).max(2000) }).parse(request.body);
    const saved = await change(request, async (trx, person) => {
      await sql`select pg_advisory_xact_lock(hashtext(${id}))`.execute(trx);
      const decision = await lastDecision(trx, id);
      const told = (decision?.details as { told?: string[] } | undefined)?.told ?? [];
      if (!decision?.actorId || !told.includes(person.id)) throw new AppError("NOT_FOUND");
      if (UNDONE.includes(decision.action)) throw new AppError("WRONG_STEP");
      const earlier = await trx
        .selectFrom("complaint")
        .innerJoin("complaintAppeal", "complaintAppeal.complaintId", "complaint.id")
        .where("complaint.subjectId", "=", id)
        .where("complaintAppeal.raisedBy", "=", person.id)
        .where("complaint.createdAt", ">=", decision.recordedAt)
        .select("complaint.id")
        .executeTakeFirst();
      if (earlier) throw new AppError("WRONG_STEP");
      const complaint = await trx
        .insertInto("complaint")
        .values({
          raisedBy: person.id,
          category: "decision",
          aboutDecision: decision.action,
          subjectType: decision.subjectType,
          subjectId: id,
          description: `${decision.action}: ${decision.reason}`,
          acknowledgeBy: now,
          resolveBy: now,
          acknowledgedAt: now,
          resolvedAt: now,
          decidedBy: decision.actorId,
          outcome: "decided",
        })
        .returning(["id", "number"])
        .executeTakeFirstOrThrow();
      await trx
        .insertInto("complaintAppeal")
        .values({
          complaintId: complaint.id,
          raisedBy: person.id,
          reason: body.reason,
          firstReviewer: decision.actorId,
        })
        .execute();
      return { number: complaint.number };
    });
    return reply.status(201).send(saved);
  });
}

export function workspace(app: FastifyInstance) {
  const { db } = app;

  app.get("/staff/properties/:id", async (request) => {
    staff(request, "reviewer", "support");
    const { id } = idParam.parse(request.params);
    return db.transaction().execute((trx) => workspaceOf(trx, id));
  });
  fileActions(app);
  reviewActions(app);
  placeReviewActions(app);
  offerActions(app);
  propertyActions(app);
  appealDecisions(app);
}
