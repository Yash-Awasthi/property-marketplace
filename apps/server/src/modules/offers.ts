import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { audit } from "../audit.ts";
import { keyedHash, keyedHashes } from "../crypto.ts";
import { asAccount, lock, now, sql, type Trx } from "../db.ts";
import { AppError } from "../errors.ts";
import { change, idParam, limit, type Person, signedIn } from "../http.ts";
import { announce } from "../live.ts";
import { findMatches, findPlace, joinOrCreate, propertyInput } from "../matching.ts";
import { notify } from "../notify.ts";
import { evaluateOffer, loadOffer, refuseUnlawful, setStatus } from "../publishing.ts";
import { LAND, settings } from "../settings.ts";
import { canReach, sendText } from "../sms.ts";
import { rulesFor } from "../state-rules.ts";
import { accountOf, contact, ownContact } from "./identity.ts";

const paise = z.int().min(0).max(1e15);
export const terms = z.strictObject({
  pricePaise: paise.min(100).nullable(),
  depositPaise: paise.nullable(),
  maintenancePaise: paise.nullable(),
  brokeragePaise: paise.nullable(),
  availableFrom: z.iso.date().nullable(),
  noticePeriodDays: z.int().min(0).max(365).nullable(),
  description: z.string().trim().max(5000),
  tribalLand: z.enum(["no", "yes", "unknown"]).nullable(),
});

const OPEN = ["draft", "checking", "live", "paused"] as const;

/** Locks the seller's own offer. Others get the same answer as for one that does not exist. */
export async function ownOffer(trx: Trx, person: Person, id: string) {
  const offer = await trx
    .selectFrom("offer")
    .where("id", "=", id)
    .where("sellerId", "=", person.id)
    .selectAll()
    .forUpdate()
    .executeTakeFirst();
  if (!offer) throw new AppError("NOT_FOUND");
  return offer;
}

function checkVersion(request: FastifyRequest, version: number) {
  const seen = request.headers["if-match"]?.replace(/\D/g, "");
  if (seen && Number(seen) !== version) throw new AppError("CHANGED", { extra: { version } });
}

/** Everything the seller still has to do before sending the offer. */
async function missing(trx: Trx, offerId: string): Promise<string[]> {
  const offer = (await loadOffer(trx, offerId))!;
  const row = await trx.selectFrom("offer").where("id", "=", offerId).selectAll().executeTakeFirstOrThrow();
  const { photos } = await trx
    .selectFrom("media")
    .where("offerId", "=", offerId)
    .where("kind", "in", ["photo", "photo_360"])
    .where("addedBy", "is", null)
    .where("state", "in", ["checking", "ready"])
    .select(sql<number>`count(*)`.as("photos"))
    .executeTakeFirstOrThrow();
  const proof = await trx
    .selectFrom("authority")
    .where("offerId", "=", offerId)
    .where("revokedAt", "is", null)
    .where("result", "in", ["pending", "passed"])
    .select("id")
    .limit(1)
    .executeTakeFirst();
  const checked = await trx
    .selectFrom("verification")
    .where("accountId", "=", offer.sellerId)
    .where("kind", "=", "identity")
    .where("result", "in", ["pending", "passed"])
    .select("id")
    .limit(1)
    .executeTakeFirst();
  const rent = offer.intent === "rent";
  return [
    row.pricePaise === null && "price",
    rent && row.depositPaise === null && "deposit",
    rent && row.maintenancePaise === null && "maintenance",
    rent && row.availableFrom === null && "available_from",
    rent && row.noticePeriodDays === null && "notice_period",
    row.tribalLand === null && "tribal_land",
    photos < settings.photosNeeded[LAND.has(offer.type) ? "land" : "building"] && "photos",
    !proof && "authority",
    !checked && "identity",
  ].filter((item): item is string => Boolean(item));
}

async function fullOffer(trx: Trx, person: Person, id: string) {
  const offer = await trx
    .selectFrom("offer")
    .innerJoin("property", "property.id", "offer.propertyId")
    .innerJoin("locality", "locality.id", "property.localityId")
    .where("offer.id", "=", id)
    .where("offer.sellerId", "=", person.id)
    .selectAll("offer")
    .select([
      "property.type",
      "property.status as propertyStatus",
      "property.typedAddress",
      "property.pinCode",
      "property.latitude",
      "property.longitude",
      "property.areaSqft",
      "property.bedrooms",
      "property.details",
      "property.boundaryGeojson",
      "property.stateCode",
      "property.privateUnit",
      "locality.id as localityId",
      "locality.nameEn",
      "locality.nameHi",
      "locality.district",
    ])
    .executeTakeFirst();
  if (!offer) throw new AppError("NOT_FOUND");
  const checks = await trx
    .selectFrom("offerCheck")
    .where("offerId", "=", id)
    .select(["kind", "result", "reason", "updatedAt"])
    .execute();
  const media = await trx
    .selectFrom("media")
    .where("offerId", "=", id)
    .where(sql<boolean>`rejected_reason is distinct from 'kept_aside'`)
    .select([
      "id",
      "kind",
      "state",
      "variants",
      "hostedUrl",
      "altered",
      "label",
      "position",
      "bytes",
      "uploadedBytes",
      "rejectedReason",
    ])
    .orderBy("position")
    .orderBy("id")
    .execute();
  const authority = await trx
    .selectFrom("authority")
    .where("offerId", "=", id)
    .select(["id", "kind", "result", "note", "documentId", "revokedAt", "createdAt"])
    .orderBy("createdAt")
    .execute();
  const activity = await trx
    .selectFrom("offerDay")
    .where("offerId", "=", id)
    .where("day", ">", sql<string>`current_date - 30`)
    .select([sql<number>`coalesce(sum(views), 0)`.as("views"), sql<number>`coalesce(sum(contacts), 0)`.as("contacts")])
    .executeTakeFirstOrThrow();
  const set = await rulesFor(trx, offer.stateCode);
  const wanted = LAND.has(offer.type) ? "land" : "building";
  const papers = await trx
    .selectFrom("offerPaper")
    .where("offerId", "=", id)
    .distinctOn("kind")
    .select(["kind", "result", "note"])
    .orderBy("kind")
    .orderBy("createdAt", "desc")
    .execute();
  const checklist = (set?.rules.papers ?? [])
    .filter((paper) => paper.for === wanted)
    .map(({ kind, en, hi }) => ({
      kind,
      en,
      hi,
      result: papers.find((paper) => paper.kind === kind)?.result ?? null,
      note: papers.find((paper) => paper.kind === kind)?.note ?? null,
    }));
  return { ...offer, checks, media, authority, checklist, last30Days: activity, missing: await missing(trx, id) };
}

export async function offers(app: FastifyInstance) {
  const { db } = app;

  app.post("/properties/match", async (request) => {
    const person = signedIn(request);
    await limit(db, `match:${person.id}`, 120, 3600);
    const input = propertyInput.parse(request.body);
    return db.transaction().execute(async (trx) => {
      const { exact, possible } = await findMatches(trx, input, await findPlace(trx, input.localityId));
      if (exact[0]) {
        const property = await trx
          .selectFrom("property")
          .where("id", "=", exact[0])
          .select(["id", "typedAddress", "areaSqft", "type", "latitude", "longitude"])
          .executeTakeFirstOrThrow();
        return { result: "same", property };
      }
      return possible.length ? { result: "possible", candidates: possible } : { result: "new" };
    });
  });

  app.post("/offers", async (request, reply) => {
    const body = z
      .strictObject({
        intent: z.enum(["sale", "rent"]),
        sellerRole: z.enum(["owner", "representative", "broker", "builder"]),
        property: propertyInput.optional(),
        propertyId: z.uuid().optional(),
        /** The seller has seen the possible matches and says this is another place. */
        different: z.boolean().default(false),
        terms: terms.partial().default({}),
      })
      .refine((value) => Boolean(value.property) !== Boolean(value.propertyId), "Send a property or its id")
      .parse(request.body);
    const person = signedIn(request);
    await limit(db, `offer:${person.id}`, 60, 86_400);

    const saved = await change(request, async (trx) => {
      let target = { propertyId: body.propertyId!, joined: true };
      if (body.property) target = await joinOrCreate(trx, person, body.property, body.different);
      else {
        const found = await trx
          .selectFrom("property")
          .where("id", "=", body.propertyId!)
          .where("status", "!=", "merged")
          .select("id")
          .executeTakeFirst();
        if (!found) throw new AppError("NOT_FOUND");
      }
      await lock(trx, `offer|${target.propertyId}|${person.id}|${body.intent}`);
      const already = await trx
        .selectFrom("offer")
        .where("propertyId", "=", target.propertyId)
        .where("sellerId", "=", person.id)
        .where("intent", "=", body.intent)
        .where("status", "in", [...OPEN])
        .select("id")
        .executeTakeFirst();
      if (already) throw new AppError("ALREADY_LISTED", { extra: { offerId: already.id } });
      const { id } = await trx
        .insertInto("offer")
        .values({
          ...body.terms,
          propertyId: target.propertyId,
          sellerId: person.id,
          sellerRole: body.sellerRole,
          intent: body.intent,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      return { id, ...target };
    });
    return reply.status(201).send(saved);
  });

  app.get("/me/offers", async (request) => {
    const person = signedIn(request);
    const items = await db
      .selectFrom("offer")
      .innerJoin("property", "property.id", "offer.propertyId")
      .innerJoin("locality", "locality.id", "property.localityId")
      .where("offer.sellerId", "=", person.id)
      .select((eb) => [
        "offer.id",
        "offer.propertyId",
        "offer.intent",
        "offer.status",
        "offer.pricePaise",
        "offer.closedReason",
        "offer.availabilityConfirmedAt",
        "offer.updatedAt",
        "property.type",
        "property.typedAddress",
        "property.areaSqft",
        "locality.nameEn",
        "locality.nameHi",
        eb
          .selectFrom("media")
          .whereRef("media.offerId", "=", "offer.id")
          .where("media.kind", "=", "photo")
          .where("media.state", "=", "ready")
          .orderBy("media.position")
          .orderBy("media.id")
          .limit(1)
          .select("media.variants")
          .as("photo"),
        eb
          .selectFrom("offerCheck")
          .whereRef("offerCheck.offerId", "=", "offer.id")
          .where("offerCheck.result", "!=", "passed")
          .select(sql<number>`count(*)`.as("count"))
          .as("checksLeft"),
      ])
      .orderBy("offer.updatedAt", "desc")
      .limit(200)
      .execute();
    return { items };
  });

  app.get("/offers/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    return db.transaction().execute((trx) => fullOffer(trx, person, id));
  });

  app.patch("/offers/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const body = terms.partial().parse(request.body);
    return change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      checkVersion(request, offer.version);
      if (!(OPEN as readonly string[]).includes(offer.status)) throw new AppError("WRONG_STEP");
      await trx
        .updateTable("offer")
        .set((eb) => ({ ...body, updatedAt: now, version: eb("version", "+", 1) }))
        .where("id", "=", id)
        .execute();
      if (offer.status !== "draft") {
        await refuseUnlawful(trx, (await loadOffer(trx, id))!);
        const changed = [
          body.description !== undefined && body.description !== offer.description && "words",
          body.tribalLand !== undefined && body.tribalLand !== offer.tribalLand && "tribal_land",
        ].filter((kind): kind is string => Boolean(kind));
        // A reviewer approved the old text, not the new one.
        if (changed.length) {
          await trx.deleteFrom("offerCheck").where("offerId", "=", id).where("kind", "in", changed).execute();
        }
        await evaluateOffer(trx, id);
        if (body.pricePaise !== undefined && body.pricePaise !== offer.pricePaise) {
          await announce(trx, {
            type: "offer.changed",
            property: offer.propertyId,
            data: { offerId: id, pricePaise: body.pricePaise },
          });
        }
      }
      return fullOffer(trx, person, id);
    });
  });

  app.post("/offers/:id/submit", async (request) => {
    const { id } = idParam.parse(request.params);
    return change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      if (offer.status !== "draft") throw new AppError("WRONG_STEP");
      const left = await missing(trx, id);
      if (left.length) throw new AppError("INCOMPLETE", { extra: { missing: left } });
      await refuseUnlawful(trx, (await loadOffer(trx, id))!);
      await setStatus(trx, id, "checking");
      await evaluateOffer(trx, id);
      return fullOffer(trx, person, id);
    });
  });

  app.post("/offers/:id/confirm-availability", async (request) => {
    const { id } = idParam.parse(request.params);
    return change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      if (offer.status !== "live" && offer.status !== "paused") throw new AppError("WRONG_STEP");
      await trx
        .updateTable("offer")
        .set({ availabilityConfirmedAt: now, updatedAt: now })
        .where("id", "=", id)
        .execute();
      if (offer.status === "paused") {
        await setStatus(trx, id, "checking");
        await evaluateOffer(trx, id);
      }
      return fullOffer(trx, person, id);
    });
  });

  app.post("/offers/:id/close", async (request) => {
    const { id } = idParam.parse(request.params);
    const { reason } = z.object({ reason: z.enum(["sold", "let", "withdrawn"]) }).parse(request.body);
    return change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      if (!(OPEN as readonly string[]).includes(offer.status)) throw new AppError("WRONG_STEP");
      if ((reason === "sold") !== (offer.intent === "sale") && reason !== "withdrawn") throw new AppError("WRONG_STEP");
      const wasPublic = offer.publishedAt !== null;
      await setStatus(trx, id, "closed", reason);
      if (reason === "withdrawn" || !wasPublic) return { closed: [id] };

      const others = await trx
        .selectFrom("offer")
        .where("propertyId", "=", offer.propertyId)
        .where("intent", "=", offer.intent)
        .where("status", "in", ["checking", "live", "paused"])
        .select(["id", "sellerId", "sellerRole"])
        .orderBy("id")
        .execute();
      const checkedOwner =
        offer.sellerRole === "owner" &&
        (await trx
          .selectFrom("authority")
          .where("offerId", "=", id)
          .where("result", "=", "passed")
          .where("revokedAt", "is", null)
          .select("id")
          .limit(1)
          .executeTakeFirst());
      if (!checkedOwner) {
        for (const owner of others.filter((other) => other.sellerRole === "owner")) {
          await notify(trx, owner.sellerId, "offers", "confirm_sold", `sold:${id}`, { offerId: owner.id, reason });
        }
        return { closed: [id], ownerMustConfirm: true };
      }
      for (const other of others) {
        await setStatus(trx, other.id, "closed", reason);
        await notify(trx, other.sellerId, "offers", "owner_closed", `closed:${other.id}`, {
          offerId: other.id,
          reason,
        });
      }
      const savers = await trx
        .selectFrom("savedProperty")
        .where("propertyId", "=", offer.propertyId)
        .select("accountId")
        .execute();
      for (const { accountId } of savers) {
        await notify(trx, accountId, "alerts", "saved_closed", `closed:${offer.propertyId}:${id}`, {
          propertyId: offer.propertyId,
          reason,
        });
      }
      return { closed: [id, ...others.map((other) => other.id)] };
    });
  });

  app.post("/offers/:id/reopen", async (request) => {
    const { id } = idParam.parse(request.params);
    return change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      if (offer.status !== "closed" && offer.status !== "expired") throw new AppError("WRONG_STEP");
      await lock(trx, `offer|${offer.propertyId}|${person.id}|${offer.intent}`);
      const other = await trx
        .selectFrom("offer")
        .where("propertyId", "=", offer.propertyId)
        .where("sellerId", "=", person.id)
        .where("intent", "=", offer.intent)
        .where("status", "in", [...OPEN])
        .select("id")
        .executeTakeFirst();
      if (other) throw new AppError("ALREADY_LISTED", { extra: { offerId: other.id } });
      await setStatus(trx, id, "draft");
      return fullOffer(trx, person, id);
    });
  });

  app.post("/offers/:id/authority", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const body = z
      .discriminatedUnion("kind", [
        z.object({ kind: z.enum(["title", "power_of_attorney", "rera_project"]), documentId: z.uuid() }),
        z.object({ kind: z.literal("owner_consent"), ownerContact: contact }),
      ])
      .parse(request.body);
    const person = signedIn(request);
    await limit(db, `authority:${person.id}`, 20, 86_400);
    const saved = await change(request, async (trx) => {
      const offer = await ownOffer(trx, person, id);
      if (!(OPEN as readonly string[]).includes(offer.status)) throw new AppError("WRONG_STEP");
      let documentId: string | null = null;
      let ownerContactHash: Buffer | null = null;
      let ownerId: string | null = null;
      if (body.kind === "owner_consent") {
        ownerContactHash = keyedHash(body.ownerContact.value);
        ownerId = await accountOf(trx, body.ownerContact.value);
        if (ownerId === person.id)
          throw new AppError("BAD_REQUEST", { fields: { ownerContact: "Enter the owner's number, not yours" } });
      } else {
        const document = await trx
          .selectFrom("document")
          .where("id", "=", body.documentId)
          .where("accountId", "=", person.id)
          .where("state", "in", ["checking", "ready"])
          .select("id")
          .executeTakeFirst();
        if (!document) throw new AppError("NOT_FOUND");
        documentId = document.id;
      }
      const row = await trx
        .insertInto("authority")
        .values({ offerId: id, kind: body.kind, documentId, ownerContactHash })
        .returning(["id", "kind", "result", "createdAt"])
        .executeTakeFirstOrThrow();
      if (ownerId)
        await notify(trx, ownerId, "offers", "broker_request", `authority:${row.id}`, { authorityId: row.id });
      await evaluateOffer(trx, id);
      return row;
    });
    if (body.kind === "owner_consent") {
      const to = body.ownerContact.value;
      // The request is saved. The broker is told when the owner could not be reached and must be asked in person.
      const ownerTold = canReach(to)
        ? await sendText(
            to,
            "A broker asks your permission to list your property. Sign in with this number to say yes or no. If you do not own one, say no.",
            "broker_request",
          ).then(
            () => true,
            (error) => {
              request.log.error({ err: error }, "owner not told");
              return false;
            },
          )
        : false;
      return reply.status(201).send({ ...saved, ownerTold });
    }
    return reply.status(201).send(saved);
  });

  /** One paper of the state's checklist. Buyers see only whether it was given and reviewed. */
  app.post("/offers/:id/papers", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const body = z.object({ kind: z.string().max(40), documentId: z.uuid() }).parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const offer = await fullOffer(trx, person, id);
      if (!(OPEN as readonly string[]).includes(offer.status)) throw new AppError("WRONG_STEP");
      const document = await trx
        .selectFrom("document")
        .where("id", "=", body.documentId)
        .where("accountId", "=", person.id)
        .where("kind", "=", "checklist")
        .where("state", "in", ["checking", "ready"])
        .select("id")
        .executeTakeFirst();
      if (!document || !offer.checklist.some((paper) => paper.kind === body.kind)) throw new AppError("NOT_FOUND");
      return trx
        .insertInto("offerPaper")
        .values({ offerId: id, kind: body.kind, documentId: document.id })
        .returning(["id", "kind", "result"])
        .executeTakeFirstOrThrow();
    });
    return reply.status(201).send(saved);
  });

  /** Requests from brokers to the person who signs in with the number they were sent to. */
  const ownHashes = async (trx: Trx) => {
    const own = await ownContact(trx);
    return [own.phone, own.email].flatMap((value) => (value ? keyedHashes(value) : []));
  };
  const forOwner = (trx: Trx, person: Person, hashes: Buffer[]) =>
    trx
      .selectFrom("authority")
      .innerJoin("offer", "offer.id", "authority.offerId")
      .innerJoin("property", "property.id", "offer.propertyId")
      .innerJoin("account as broker", "broker.id", "offer.sellerId")
      .where("authority.kind", "=", "owner_consent")
      .where((eb) =>
        eb.or([eb("authority.ownerContactHash", "in", hashes), eb("authority.grantedBy", "=", person.id)]),
      );

  app.get("/me/consent-requests", async (request) => {
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => ({
      items: await forOwner(trx, person, await ownHashes(trx))
        .select([
          "authority.id",
          "authority.result",
          "authority.grantedBy",
          "authority.revokedAt",
          "authority.createdAt",
          "offer.id as offerId",
          "offer.intent",
          "offer.pricePaise",
          "offer.propertyId",
          "property.typedAddress",
          "broker.displayName as broker",
        ])
        .orderBy("authority.createdAt", "desc")
        .limit(100)
        .execute(),
    }));
  });

  app.post("/me/consent-requests/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const { allow } = z.object({ allow: z.boolean() }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await forOwner(trx, person, await ownHashes(trx))
        .where("authority.id", "=", id)
        .where("authority.result", "=", "pending")
        .where("authority.grantedBy", "is", null)
        .select(["authority.offerId", "offer.propertyId", "offer.sellerId"])
        .forUpdate("authority")
        .executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      // A broker could name a friend's number, so a yes counts at once only from a checked owner.
      const isOwner = await checkedOwner(trx, person.id, row.propertyId);
      await trx
        .updateTable("authority")
        .set({
          grantedBy: person.id,
          result: allow ? (isOwner ? "passed" : "pending") : "failed",
          checkedAt: allow && !isOwner ? null : now,
          note: allow ? (isOwner ? null : "owner_agreed") : "owner_refused",
        })
        .where("id", "=", id)
        .execute();
      await audit(trx, person.id, allow ? "consent.give" : "consent.refuse", { type: "offer", id: row.offerId }, null);
      await notify(trx, row.sellerId, "offers", allow ? "owner_agreed" : "owner_refused", `consent:${id}`, {
        offerId: row.offerId,
      });
      await evaluateOffer(trx, row.offerId);
      return { allowed: allow, ownershipChecked: isOwner };
    });
  });

  app.delete("/properties/:id/broker-consents/:offerId", async (request, reply) => {
    const { id, offerId } = z.object({ id: z.uuid(), offerId: z.uuid() }).parse(request.params);
    await change(request, async (trx, person) => {
      const isOwner = await checkedOwner(trx, person.id, id);
      const rows = await trx
        .updateTable("authority")
        .set({ revokedAt: now, note: "owner_withdrew" })
        .where("kind", "=", "owner_consent")
        .where("revokedAt", "is", null)
        .where("offerId", "=", (eb) =>
          eb.selectFrom("offer").where("id", "=", offerId).where("propertyId", "=", id).select("id"),
        )
        .$if(!isOwner, (query) => query.where("grantedBy", "=", person.id))
        .returning("id")
        .execute();
      if (!rows.length) throw new AppError("NOT_FOUND");
      const offer = await trx
        .selectFrom("offer")
        .where("id", "=", offerId)
        .select("sellerId")
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "consent.withdraw", { type: "offer", id: offerId }, null);
      await notify(trx, offer.sellerId, "offers", "owner_withdrew", `withdraw:${rows[0]!.id}`, { offerId });
      await evaluateOffer(trx, offerId);
    });
    return reply.status(204).send();
  });

  for (const [path, table] of [
    ["live-video", "liveVideoCheck"],
    ["site-visits", "siteVisit"],
  ] as const) {
    app.post(`/offers/:id/${path}`, async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const { at } = z.object({ at: z.iso.datetime({ offset: true }) }).parse(request.body);
      const when = new Date(at);
      if (when.getTime() < Date.now() || when.getTime() > Date.now() + 60 * 86_400_000) {
        throw new AppError("BAD_REQUEST", { fields: { at: "Choose a time in the next 60 days" } });
      }
      const saved = await change(request, async (trx, person) => {
        const offer = await ownOffer(trx, person, id);
        if (!(OPEN as readonly string[]).includes(offer.status)) throw new AppError("WRONG_STEP");
        const waiting =
          table === "siteVisit"
            ? await trx
                .selectFrom(table)
                .where("offerId", "=", id)
                .where("visitedAt", "is", null)
                .select("id")
                .executeTakeFirst()
            : await trx
                .selectFrom(table)
                .where("offerId", "=", id)
                .where("result", "=", "pending")
                .select("id")
                .executeTakeFirst();
        if (waiting) {
          await trx.updateTable(table).set({ scheduledAt: when }).where("id", "=", waiting.id).execute();
          return { id: waiting.id, at };
        }
        const row = await trx
          .insertInto(table)
          .values({ offerId: id, scheduledAt: when })
          .returning("id")
          .executeTakeFirstOrThrow();
        return { id: row.id, at };
      });
      return reply.status(201).send(saved);
    });
  }
}

/** This person proved that they own the property. */
export async function checkedOwner(trx: Trx, accountId: string, propertyId: string): Promise<boolean> {
  const row = await trx
    .selectFrom("authority")
    .innerJoin("offer", "offer.id", "authority.offerId")
    .where("offer.propertyId", "=", propertyId)
    .where("offer.sellerId", "=", accountId)
    .where("offer.sellerRole", "=", "owner")
    .where("authority.kind", "=", "title")
    .where("authority.result", "=", "passed")
    .where("authority.revokedAt", "is", null)
    .select("authority.id")
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}
