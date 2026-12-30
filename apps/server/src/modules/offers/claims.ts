/** An owner proves a property without listing it, and decides who else may offer it. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { asAccount, lock, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, limit, type Person, signedIn } from "../../http.ts";
import { notify } from "../../notify.ts";
import { BY_STAFF, evaluateOffer, ownersOf, setStatus } from "../../publishing.ts";
import { refuseOrdered } from "../../removal-orders.ts";
import { regroup } from "../../report-groups.ts";
import { settings } from "../../settings.ts";
import { visibility } from "../../visibility.ts";
import { OPEN, ownOffer } from "./shared.ts";

/** This person proved that they own the property. */
export const checkedOwner = async (trx: Trx, accountId: string, propertyId: string): Promise<boolean> =>
  (await asSystem(() => ownersOf(trx, propertyId))).includes(accountId);

/** Takes back the yes to a broker, given here or on paper. A proven owner may end that of another owner too. */
async function withdrawConsent(trx: Trx, person: Person, propertyId: string, offerId: string) {
  const owns = await checkedOwner(trx, person.id, propertyId);
  await asSystem(async () => {
    // The title stays: it proves who owns the property, also to the next broker.
    const [consent] = await trx
      .updateTable("authority")
      .set({ revokedAt: now, note: "owner_withdrew", askedPricePaise: null })
      .where("kind", "in", ["owner_consent", "signed_consent"])
      .$if(!owns, (query) => query.where("kind", "=", "owner_consent").where("grantedBy", "=", person.id))
      .where("revokedAt", "is", null)
      .where("offerId", "=", (eb) =>
        eb.selectFrom("offer").where("id", "=", offerId).where("propertyId", "=", propertyId).select("id"),
      )
      .returning("id")
      .execute();
    if (!consent) throw new AppError("NOT_FOUND");
    const offer = await trx.selectFrom("offer").where("id", "=", offerId).select("sellerId").executeTakeFirstOrThrow();
    await audit(trx, person.id, "consent.withdraw", { type: "offer", id: offerId }, null);
    await notify(trx, offer.sellerId, "offers", "owner_withdrew", `withdraw:${consent.id}`, { offerId });
    await evaluateOffer(trx, offerId);
  });
}

/** Staff find out whether the power of attorney or the contract with the builder has ended. */
async function askStaff(trx: Trx, person: Person, offerId: string, description: string) {
  const hours = settings.complaint.resolveDays * 24;
  await trx
    .insertInto("complaint")
    .values({
      raisedBy: person.id,
      category: "wrong_details",
      subjectType: "offer",
      subjectId: offerId,
      description,
      acknowledgeBy: sql<Date>`now() + make_interval(hours => ${Math.min(hours, settings.complaint.acknowledgeHours)})`,
      resolveBy: sql<Date>`now() + make_interval(hours => ${hours})`,
    })
    .execute();
  await regroup(trx, "offer", offerId);
}

export async function claims(app: FastifyInstance) {
  const { db } = app;

  app.post("/properties/:id/claim", { config: { who: "active" } }, async (request, reply) => {
    const { id: propertyId } = idParam.parse(request.params);
    const person = signedIn(request);
    await limit(db, `offer:${person.id}`, 60, 86_400);
    const made = await change(request, async (trx) => {
      if ((await visibility(trx, propertyId)).page !== "public") throw new AppError("NOT_FOUND");
      await refuseOrdered(trx, [propertyId]);
      await lock(trx, `offer|${propertyId}|${person.id}|sale`);
      const already = await trx
        .selectFrom("offer")
        .where("propertyId", "=", propertyId)
        .where("sellerId", "=", person.id)
        .where("status", "in", [...OPEN])
        .orderBy(sql`seller_role = 'owner'`, "desc")
        .select("id")
        .limit(1)
        .executeTakeFirst();
      if (already) throw new AppError("ALREADY_LISTED", { extra: { offerId: already.id } });
      return trx
        .insertInto("offer")
        .values({
          propertyId,
          sellerId: person.id,
          sellerRole: "owner",
          intent: "sale",
          claim: true,
          brokeragePaise: 0,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
    });
    return reply.status(201).send(made);
  });

  /** The claim becomes an ordinary draft, with the papers that were sent for it. */
  app.post("/offers/:id/list", { config: { who: "active" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    return change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      if (!offer.claim || offer.status !== "draft") throw new AppError("WRONG_STEP");
      await trx.updateTable("offer").set({ claim: false, updatedAt: now }).where("id", "=", id).execute();
      return { id };
    });
  });

  /** The others who offer this property, for its proven owner. */
  app.get("/properties/:id/other-offers", async (request) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => {
      if (!(await checkedOwner(trx, person.id, id))) return { proven: false, items: [] };
      const items = await asSystem(() =>
        trx
          .selectFrom("offer")
          .innerJoin("account", "account.id", "offer.sellerId")
          .where("offer.propertyId", "=", id)
          .where("offer.sellerId", "!=", person.id)
          .where("offer.status", "=", "live")
          .select([
            "offer.id",
            "account.displayName as name",
            "offer.sellerRole as role",
            "offer.intent",
            "offer.pricePaise",
          ])
          .orderBy("offer.publishedAt")
          .limit(100)
          .execute(),
      );
      return { proven: true, items };
    });
  });

  /** A broker goes at once, a representative is hidden until staff decide, and a builder stays until they do. */
  app.post("/properties/:id/other-offers/:offerId/take-down", async (request) => {
    const { id, offerId } = z.object({ id: z.uuid(), offerId: z.uuid() }).parse(request.params);
    return change(request, async (trx, person) => {
      if (!(await checkedOwner(trx, person.id, id))) throw new AppError("NOT_FOUND");
      const offer = await asSystem(() =>
        trx
          .selectFrom("offer")
          .where("id", "=", offerId)
          .where("propertyId", "=", id)
          .where("status", "=", "live")
          .select(["sellerId", "sellerRole"])
          .forUpdate()
          .executeTakeFirst(),
      );
      if (!offer || offer.sellerId === person.id) throw new AppError("NOT_FOUND");
      // Two owners who disagree are a question about the ownership, not about one offer.
      if (offer.sellerRole === "owner") throw new AppError("WRONG_STEP");
      if (offer.sellerRole === "broker") {
        await withdrawConsent(trx, person, id, offerId);
        return { result: "taken_down" };
      }
      await limit(trx, `objects:${person.id}:${offerId}`, 1, 30 * 86_400);
      const hide = offer.sellerRole === "representative";
      await askStaff(
        trx,
        person,
        offerId,
        hide
          ? "The proven owner says that this representative may no longer offer the property. The offer is hidden until the power of attorney is checked."
          : "The proven owner says that this builder may not offer the property. The offer stays until the contract is checked.",
      );
      if (hide) {
        await asSystem(async () => {
          await setStatus(trx, offerId, "paused", `${BY_STAFF}owner_objects`);
          await notify(trx, offer.sellerId, "offers", "offer_hidden", `objects:${offerId}:${Date.now()}`, {
            offerId,
            check: "owner_objects",
          });
        });
      }
      await audit(trx, person.id, "offer.object", { type: "offer", id: offerId }, null, { role: offer.sellerRole });
      return { result: hide ? "hidden" : "asked" };
    });
  });

  app.delete("/properties/:id/broker-consents/:offerId", async (request, reply) => {
    const { id, offerId } = z.object({ id: z.uuid(), offerId: z.uuid() }).parse(request.params);
    await change(request, (trx, person) => withdrawConsent(trx, person, id, offerId));
    return reply.status(204).send();
  });
}
