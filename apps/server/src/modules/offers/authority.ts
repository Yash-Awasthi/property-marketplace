import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { keyedHash, keyedHashes } from "../../crypto.ts";
import { asAccount, now, sql, type Trx } from "../../db.ts";
import type { OfferStatus } from "../../db-types.ts";
import { AppError } from "../../errors.ts";
import { writeNumber } from "../../facts.ts";
import { change, idParam, limit, type Person, signedIn } from "../../http.ts";
import { numberKey } from "../../names.ts";
import { notify } from "../../notify.ts";
import { evaluateOffer } from "../../publishing.ts";
import { settings } from "../../settings.ts";
import { canReach, sendText } from "../../sms.ts";
import { rulesFor } from "../../state-rules.ts";
import { accountOf, contact, ownHashes } from "../identity.ts";
import { checkedOwner } from "./claims.ts";
import { setPrice } from "./lifecycle.ts";
import { OPEN, ownOffer, paise } from "./shared.ts";

type Kind = "title" | "owner_consent" | "signed_consent" | "power_of_attorney" | "rera_project" | "lease";
type Role = "owner" | "representative" | "broker" | "builder";

/** What an owner agrees to: the range that they give, or a tenth around the price. It always holds the price itself. */
export function rangeFor(price: number | null, lowest?: number, highest?: number) {
  const share = settings.consent.percent / 100;
  const low = lowest ?? Math.max(1, Math.floor((price ?? 0) * (1 - share)));
  const high = highest ?? Math.ceil((price ?? 0) * (1 + share));
  if (price === null || low > price || high < price) {
    const field = price !== null && high < price ? "highestPaise" : "lowestPaise";
    throw new AppError("BAD_REQUEST", {
      fields: { [field]: "The range must hold the price of the broker" },
      problems: { [field]: { code: "range_without_price" } },
    });
  }
  return { low, high };
}

/** The papers each seller may send for this property. */
export const allowedPapers = (role: Role, type: string): Kind[] =>
  ({
    owner: ["title"],
    representative: type === "pg" ? ["lease"] : ["power_of_attorney", "title"],
    broker: ["owner_consent", "signed_consent"],
    builder: [type === "project" ? "rera_project" : "title"],
  })[role] as Kind[];

const isOpen = (status: OfferStatus) => (OPEN as readonly string[]).includes(status);

/** When an unanswered request to an owner is over. Older rows have no date of their own. */
const requestEnds = sql<Date>`coalesce(authority.ends_at, authority.created_at + make_interval(days => ${settings.ownerRequests.endDays}))`;

/**
 * The project's own number, in the format of its state. A property that only this seller has takes it at once,
 * a shared one when a reviewer passes the paper, which keeps it until then.
 */
async function projectNumber(trx: Trx, offer: { propertyId: string; sellerId: string }, given: string | undefined) {
  const { propertyId, sellerId } = offer;
  const property = await trx
    .selectFrom("property")
    .where("id", "=", propertyId)
    .select(["stateCode", "details"])
    .forUpdate()
    .executeTakeFirstOrThrow();
  const { identity, noReraReason } = property.details as { identity?: { reraNumber?: string }; noReraReason?: string };
  const saved = identity?.reraNumber;
  const refuse = (english: string, code: string) =>
    new AppError("BAD_REQUEST", { fields: { reference: english }, problems: { reference: { code } } });
  if (given && saved && numberKey(given) !== numberKey(saved))
    throw refuse("This is not the registration number of the listing", "not_the_same");
  const number = given ?? saved;
  if (!number) {
    if (noReraReason) return null;
    throw refuse("Enter the registration number", "needed");
  }
  const format = (await rulesFor(trx, property.stateCode))?.rules.registrationFormat.project;
  if (format && !new RegExp(format).test(number))
    throw refuse("This does not look like a registration number of this state", "registration_format");
  if (saved) return number;
  await asSystem(async () => {
    const shared = await trx
      .selectFrom("offer")
      .where("propertyId", "=", propertyId)
      .where((eb) => eb.or([eb("sellerId", "!=", sellerId), eb("publishedAt", "is not", null)]))
      .select("id")
      .limit(1)
      .executeTakeFirst();
    if (shared) return;
    await writeNumber(trx, propertyId, property.stateCode, number);
    // Or the facts without it would come back when the right of the seller is proved.
    await trx
      .updateTable("propertySubmission")
      .set({
        facts: sql`jsonb_set(facts, '{identity}', coalesce(facts -> 'identity', '{}') || jsonb_build_object('reraNumber', ${number}::text))`,
      })
      .where("propertyId", "=", propertyId)
      .where("accountId", "=", sellerId)
      .execute();
  });
  return number;
}

/** The words of the request to an owner, by SMS or by email. */
export function ownerText(language: string, name: string, place: string | null, email: boolean): string {
  return language === "hi"
    ? `${name || "एक"} (ब्रोकर) ${place} में आपकी संपत्ति सूची में डालने की अनुमति चाहते हैं। हाँ या ना कहने के लिए इस ${email ? "ईमेल" : "नंबर"} से साइन इन करें। अगर वहाँ आपकी संपत्ति नहीं है, तो ना कहें।`
    : `${name ? `${name}, a broker,` : "A broker"} asks your permission to list your property in ${place}. Sign in with this ${email ? "email address" : "number"} to say yes or no. If you do not own one there, say no.`;
}

/** What the SMS to the owner says. A display name is free text, so only its letters go to a stranger's phone. */
async function requestText(trx: Trx, to: string, brokerId: string, ownerId: string | null, propertyId: string) {
  const accounts = await trx
    .selectFrom("account")
    .where("id", "in", ownerId ? [brokerId, ownerId] : [brokerId])
    .select(["id", "displayName", "language", "noticeLanguage"])
    .execute();
  const broker = accounts.find((row) => row.id === brokerId)!;
  const reader = accounts.find((row) => row.id === ownerId) ?? broker;
  const language = reader.noticeLanguage ?? reader.language;
  const place = await trx
    .selectFrom("property")
    .innerJoin("locality", "locality.id", "property.localityId")
    .where("property.id", "=", propertyId)
    .select(["locality.nameEn", "locality.nameHi"])
    .executeTakeFirstOrThrow();
  const name = (broker.displayName ?? "")
    .replace(/[^\p{L}\p{M} ]/gu, "")
    .trim()
    .slice(0, 40);
  const where = language === "hi" ? place.nameHi : place.nameEn;
  return { text: ownerText(language, name, where, to.includes("@")), language };
}

export async function authority(app: FastifyInstance) {
  const { db } = app;

  app.post("/offers/:id/authority", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const body = z
      .discriminatedUnion("kind", [
        z.object({
          kind: z.enum(["title", "power_of_attorney", "rera_project", "lease", "signed_consent"]),
          documentId: z.uuid(),
          reference: z.string().trim().min(1).max(60).optional(),
          /** The seller owns it together with somebody. A reviewer compares the names on the paper. */
          joint: z.boolean().optional(),
        }),
        z.object({ kind: z.literal("owner_consent"), ownerContact: contact }),
      ])
      .parse(request.body);
    const person = signedIn(request);
    await limit(db, `authority:${person.id}`, 20, 86_400);
    // A repeated request gets the first answer and sends nothing again: the limit for each owner counted it once.
    let made = false;
    const { row, message } = await change(request, async (trx) => {
      const offer = await ownOffer(trx, person, id);
      if (!isOpen(offer.status)) throw new AppError("WRONG_STEP");
      const { type } = await trx
        .selectFrom("property")
        .where("id", "=", offer.propertyId)
        .select("type")
        .executeTakeFirstOrThrow();
      if (!allowedPapers(offer.sellerRole, type).includes(body.kind)) throw new AppError("PAPER_KIND");
      let documentId: string | null = null;
      let reference: string | null = null;
      let ownerContactHash: Buffer | null = null;
      let ownerId: string | null = null;
      let message: { text: string; language: string } | null = null;
      if (body.kind === "owner_consent") {
        const { value } = body.ownerContact;
        ownerContactHash = keyedHash(value);
        ownerId = await accountOf(trx, value);
        if (ownerId === person.id || ownerId === offer.sellerId)
          throw new AppError("BAD_REQUEST", {
            fields: { ownerContact: "Enter the owner's number, not yours" },
            problems: { ownerContact: { code: "contact_own" } },
          });
        if (offer.pricePaise === null) throw new AppError("PRICE_NEEDED", { extra: { missing: ["price"] } });
        // One request for each owner and property: a new one only after the earlier one is over, or soon will be.
        const earlier = await trx
          .selectFrom("authority")
          .innerJoin("offer", "offer.id", "authority.offerId")
          .where("offer.sellerId", "=", offer.sellerId)
          .where("offer.propertyId", "=", offer.propertyId)
          .where("authority.kind", "=", "owner_consent")
          .where((eb) =>
            eb.or([
              eb("authority.ownerContactHash", "in", keyedHashes(value)),
              ...(ownerId ? [eb("authority.grantedBy", "=", ownerId)] : []),
            ]),
          )
          .where((eb) =>
            eb.or([
              eb(requestEnds, ">", now),
              eb.and([
                eb("authority.result", "=", "passed"),
                eb("authority.revokedAt", "is", null),
                eb("offer.status", "in", [...OPEN]),
                sql<boolean>`coalesce(authority.expires_at > now() + make_interval(days => ${settings.consent.renewDays}), true)`,
              ]),
            ]),
          )
          .select("authority.id")
          .limit(1)
          .executeTakeFirst();
        if (earlier) throw new AppError("WRONG_STEP");
        // Counted with the request, so a refused one does not count.
        const bucket = `owner-asked:${ownerContactHash.toString("hex")}`;
        await limit(trx, bucket, settings.ownerRequests.perDay, 86_400);
        message = await requestText(trx, value, offer.sellerId, ownerId, offer.propertyId);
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
        if (body.kind === "signed_consent" && offer.pricePaise === null)
          throw new AppError("PRICE_NEEDED", { extra: { missing: ["price"] } });
        if (body.kind === "rera_project") reference = await projectNumber(trx, offer, body.reference);
      }
      const row = await trx
        .insertInto("authority")
        .values({
          offerId: id,
          kind: body.kind,
          documentId,
          reference,
          saysJoint: body.kind === "title" && offer.sellerRole === "owner" && body.joint === true,
          ownerContactHash,
          endsAt: ownerContactHash ? sql<Date>`now() + make_interval(days => ${settings.ownerRequests.endDays})` : null,
        })
        .returning(["id", "kind", "result", "createdAt"])
        .executeTakeFirstOrThrow();
      if (ownerId)
        await notify(trx, ownerId, "offers", "broker_request", `authority:${row.id}`, { authorityId: row.id });
      await evaluateOffer(trx, id);
      made = true;
      return { row, message };
    });
    if (body.kind !== "owner_consent") return reply.status(201).send(row);

    if (!made) {
      const asked = await asAccount(db, person.id, (trx) =>
        trx.selectFrom("authority").where("id", "=", row.id).select("askedAt").executeTakeFirst(),
      );
      return reply.status(201).send({ ...row, ownerTold: Boolean(asked?.askedAt) });
    }
    const to = body.ownerContact.value;
    // The request is saved. The broker is told when the owner could not be reached and must be asked in person.
    const ownerTold = canReach(to)
      ? await sendText(to, message!.text, "broker_request", message!.language).then(
          () => true,
          (error) => {
            request.log.error({ err: error }, "owner not told");
            return false;
          },
        )
      : false;
    if (ownerTold) await db.updateTable("authority").set({ askedAt: now }).where("id", "=", row.id).execute();
    return reply.status(201).send({ ...row, ownerTold });
  });

  /** Requests from brokers to the person who signs in with the number they were sent to. */
  const forOwner = (trx: Trx, person: Person, hashes: Buffer[]) =>
    trx
      .selectFrom("authority")
      .innerJoin("offer", "offer.id", "authority.offerId")
      .innerJoin("property", "property.id", "offer.propertyId")
      .innerJoin("account as broker", "broker.id", "offer.sellerId")
      .where("authority.kind", "=", "owner_consent")
      .where((eb) =>
        eb.or([
          eb("authority.grantedBy", "=", person.id),
          eb.and([
            eb("authority.ownerContactHash", "in", hashes),
            eb.or([eb("authority.grantedBy", "is not", null), eb(requestEnds, ">", now)]),
          ]),
        ]),
      );

  app.get("/me/consent-requests", async (request) => {
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => {
      const hashes = await ownHashes(trx);
      const rows = await asSystem(() =>
        forOwner(trx, person, hashes)
          .select([
            "authority.id",
            "authority.result",
            "authority.grantedBy",
            "authority.revokedAt",
            "authority.createdAt",
            "offer.id as offerId",
            "offer.intent",
            "offer.pricePaise",
            "offer.brokeragePaise",
            "authority.priceLowPaise",
            "authority.priceHighPaise",
            "authority.askedPricePaise",
            "authority.expiresAt",
            "offer.propertyId",
            "property.typedAddress",
            "broker.displayName as broker",
          ])
          .select(sql<boolean>`authority.note is not distinct from 'owner_refused'`.as("refused"))
          .select(requestEnds.as("endsAt"))
          .orderBy("authority.createdAt", "desc")
          .limit(100)
          .execute(),
      );
      // The person's own title paper for each offer, if they sent one.
      const titles = await trx
        .selectFrom("authority")
        .where("kind", "=", "title")
        .where("grantedBy", "=", person.id)
        .where("revokedAt", "is", null)
        .orderBy("createdAt", "desc")
        .select(["offerId", "result", "note"])
        .execute();
      return {
        items: rows.map((row) => {
          const title = titles.find((found) => found.offerId === row.offerId);
          return { ...row, title: title ? { result: title.result, note: title.note } : null };
        }),
      };
    });
  });

  app.post("/me/consent-requests/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const { allow, lowestPaise, highestPaise } = z
      .object({ allow: z.boolean(), lowestPaise: paise.min(1).optional(), highestPaise: paise.min(1).optional() })
      .parse(request.body);
    return change(request, async (trx, person) => {
      const hashes = await ownHashes(trx);
      const row = await asSystem(() =>
        forOwner(trx, person, hashes)
          .where("authority.id", "=", id)
          .where("authority.result", "=", "pending")
          .where("authority.grantedBy", "is", null)
          .select(["authority.offerId", "offer.propertyId", "offer.sellerId", "offer.pricePaise"])
          .forUpdate(["authority", "offer"])
          .executeTakeFirst(),
      );
      if (!row) throw new AppError("NOT_FOUND");
      const range = allow ? rangeFor(row.pricePaise, lowestPaise, highestPaise) : null;
      // A broker could name a friend's number, so a yes counts at once only from a checked owner.
      const isOwner = await checkedOwner(trx, person.id, row.propertyId);
      await asSystem(() =>
        trx
          .updateTable("authority")
          .set({
            grantedBy: person.id,
            result: allow ? (isOwner ? "passed" : "pending") : "failed",
            checkedAt: allow && !isOwner ? null : now,
            note: allow ? (isOwner ? null : "owner_agreed") : "owner_refused",
            ...(range && {
              priceLowPaise: range.low,
              priceHighPaise: range.high,
              expiresAt: sql<Date>`now() + make_interval(days => ${settings.consent.days})`,
            }),
          })
          .where("id", "=", id)
          .execute(),
      );
      await audit(trx, person.id, allow ? "consent.give" : "consent.refuse", { type: "offer", id: row.offerId }, null);
      await notify(trx, row.sellerId, "offers", allow ? "owner_agreed" : "owner_refused", `consent:${id}`, {
        offerId: row.offerId,
      });
      await evaluateOffer(trx, row.offerId);
      return { allowed: allow, ownershipChecked: isOwner };
    });
  });

  /** The answer to a price outside the range. A yes moves the range to it. */
  app.post("/me/consent-requests/:id/price", async (request) => {
    const { id } = idParam.parse(request.params);
    const { allow, pricePaise } = z.object({ allow: z.boolean(), pricePaise: paise }).parse(request.body);
    return change(request, (trx, person) =>
      asSystem(async () => {
        const row = await trx
          .selectFrom("authority")
          .innerJoin("offer", "offer.id", "authority.offerId")
          .where("authority.id", "=", id)
          .where("authority.grantedBy", "=", person.id)
          .where("authority.revokedAt", "is", null)
          .where("authority.askedPricePaise", "is not", null)
          .where("offer.status", "in", [...OPEN])
          .select(["authority.offerId", "authority.askedPricePaise", "offer.sellerId", "offer.propertyId"])
          .forUpdate(["authority", "offer"])
          .executeTakeFirst();
        if (!row) throw new AppError("NOT_FOUND");
        // The broker asked for another price since the owner looked.
        if (row.askedPricePaise !== pricePaise) throw new AppError("CHANGED");
        const { low, high } = rangeFor(pricePaise);
        await trx
          .updateTable("authority")
          .set({ askedPricePaise: null, ...(allow && { priceLowPaise: low, priceHighPaise: high }) })
          .where("id", "=", id)
          .execute();
        const action = allow ? "consent.price" : "consent.price_refuse";
        await audit(trx, person.id, action, { type: "offer", id: row.offerId }, null, { pricePaise });
        const template = allow ? "price_agreed" : "price_refused";
        await notify(trx, row.sellerId, "offers", template, `price-answer:${id}:${Date.now()}`, {
          offerId: row.offerId,
        });
        if (allow) await setPrice(trx, row, pricePaise);
        return { allowed: allow };
      }),
    );
  });

  /** The title paper of an owner who said yes. It stays theirs: the broker cannot open it. */
  app.post("/me/consent-requests/:id/title", { config: { who: "active" } }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { documentId } = z.object({ documentId: z.uuid() }).parse(request.body);
    await limit(db, `authority:${signedIn(request).id}`, 20, 86_400);
    const saved = await change(request, async (trx, person) => {
      // The offer may still be a draft of the broker, which nobody else sees.
      const consent = await asSystem(() =>
        trx
          .selectFrom("authority")
          .innerJoin("offer", "offer.id", "authority.offerId")
          .where("authority.id", "=", id)
          .where("authority.kind", "=", "owner_consent")
          .where("authority.grantedBy", "=", person.id)
          .where("authority.revokedAt", "is", null)
          .where("authority.result", "in", ["pending", "passed"])
          .select(["authority.offerId", "offer.status"])
          .forUpdate("authority")
          .executeTakeFirst(),
      );
      if (!consent) throw new AppError("NOT_FOUND");
      if (!isOpen(consent.status)) throw new AppError("WRONG_STEP");
      const document = await trx
        .selectFrom("document")
        .where("id", "=", documentId)
        .where("accountId", "=", person.id)
        .where("state", "in", ["checking", "ready"])
        .select("id")
        .executeTakeFirst();
      if (!document) throw new AppError("NOT_FOUND");
      const earlier = await trx
        .selectFrom("authority")
        .where("offerId", "=", consent.offerId)
        .where("kind", "=", "title")
        .where("grantedBy", "=", person.id)
        .where("revokedAt", "is", null)
        .where("result", "in", ["pending", "passed"])
        .select(["id", "kind", "result", "documentId"])
        .forUpdate()
        .execute();
      if (earlier.some((row) => row.result === "passed")) throw new AppError("WRONG_STEP");
      const same = earlier.find((row) => row.documentId === document.id);
      if (same) return { id: same.id, kind: same.kind, result: same.result };
      // Another paper is another case: a decision on the old one must not pass the new one.
      if (earlier.length) {
        await trx
          .updateTable("authority")
          .set({ result: "expired", note: "replaced" })
          .where(
            "id",
            "in",
            earlier.map((row) => row.id),
          )
          .execute();
      }
      const row = await trx
        .insertInto("authority")
        .values({ offerId: consent.offerId, kind: "title", documentId: document.id, grantedBy: person.id })
        .returning(["id", "kind", "result"])
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "consent.title", { type: "offer", id: consent.offerId }, null);
      await evaluateOffer(trx, consent.offerId);
      return row;
    });
    return reply.status(201).send(saved);
  });
}
