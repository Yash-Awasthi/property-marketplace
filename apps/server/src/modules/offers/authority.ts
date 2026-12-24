import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { keyedHash, keyedHashes } from "../../crypto.ts";
import { asAccount, now, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, limit, type Person, signedIn } from "../../http.ts";
import { notify } from "../../notify.ts";
import { evaluateOffer } from "../../publishing.ts";
import { canReach, sendText } from "../../sms.ts";
import { accountOf, contact, ownContact } from "../identity.ts";
import { OPEN, ownOffer } from "./shared.ts";

export async function authority(app: FastifyInstance) {
  const { db } = app;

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
