/** Who bought or rented, as both sides and papers say it. The site cannot know a deal for certain. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { asAccount, now, sql, type Trx } from "../../db.ts";
import type { Json } from "../../db-types.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, signedIn } from "../../http.ts";
import { notify } from "../../notify.ts";
import { sellsAs } from "../../office.ts";
import { BY_STAFF, setStatus } from "../../publishing.ts";
import { ownOffer } from "./shared.ts";

/** A yes counts from a buyer with a checked phone who has been there. */
const proves = sql<boolean>`buyer_proves(deal.conversation_id)`;

/** The seller says that it is sold or let. A buyer they name is asked. */
export async function reportDeal(
  trx: Trx,
  offer: { id: string; sellerId: string },
  reason: "sold" | "let",
  conversationId?: string,
) {
  const chat = conversationId
    ? await trx
        .selectFrom("conversation")
        .where("id", "=", conversationId)
        .where("offerId", "=", offer.id)
        .select(["id", "buyerId"])
        .executeTakeFirst()
    : null;
  if (conversationId && !chat) throw new AppError("NOT_FOUND");
  const deal = await asSystem(() =>
    trx
      .insertInto("deal")
      .values({
        offerId: offer.id,
        sellerId: offer.sellerId,
        conversationId: chat?.id ?? null,
        buyerId: chat?.buyerId ?? null,
        reason,
        sellerSaid: "yes",
      })
      .onConflict((conflict) =>
        conflict.columns(["offerId", "buyerId"]).doUpdateSet({
          sellerSaid: "yes",
          reason,
          counts: sql<boolean>`deal.by_paper or (deal.buyer_said is not distinct from 'yes' and ${proves})`,
        }),
      )
      .returning(["id", "buyerSaid"])
      .executeTakeFirstOrThrow(),
  );
  if (chat && !deal.buyerSaid) {
    await notify(trx, chat.buyerId, "offers", "deal_question", `deal:${deal.id}`, { dealId: deal.id, page: "deals" });
  }
}

/** The sale fell through, so nothing about it counts. */
export const undoDeals = (trx: Trx, offerId: string) =>
  asSystem(() =>
    trx.updateTable("deal").set({ sellerSaid: "no", counts: false }).where("offerId", "=", offerId).execute(),
  );

/** A deed or agreement that a reviewer has read. */
export const provenByPaper = (trx: Trx, offerId: string) =>
  asSystem(() =>
    trx
      .updateTable("deal")
      .set({ byPaper: true, counts: true, confirmedAt: sql<Date>`coalesce(confirmed_at, now())` })
      .where("id", "=", (eb) =>
        eb
          .selectFrom("deal as d")
          .where("d.offerId", "=", offerId)
          .where("d.sellerSaid", "=", "yes")
          .orderBy(sql`d.buyer_said is not distinct from 'yes'`, "desc")
          .orderBy("d.createdAt", "desc")
          .select("d.id")
          .limit(1),
      )
      .execute(),
  );

/** The paper was wrong. What is left is the word of both sides. */
export const unproveByPaper = (trx: Trx, offerId: string) =>
  asSystem(() =>
    trx
      .updateTable("deal")
      .set({
        byPaper: false,
        counts: sql<boolean>`(deal.seller_said is not distinct from 'yes' and deal.buyer_said is not distinct from 'yes' and ${proves})`,
        confirmedAt: sql<Date | null>`case when deal.buyer_said is not distinct from 'yes' and deal.seller_said is not distinct from 'yes' then deal.confirmed_at end`,
      })
      .where("offerId", "=", offerId)
      .where("byPaper", "=", true)
      .execute(),
  );

export async function deals(app: FastifyInstance) {
  const { db } = app;

  /** The people who wrote about this listing, so that the seller can say who took it. */
  app.get("/offers/:id/buyers", async (request) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => {
      await ownOffer(trx, person, id);
      const items = await trx
        .selectFrom("conversation")
        .innerJoin("account", "account.id", "conversation.buyerId")
        .where("conversation.offerId", "=", id)
        .where(sellsAs("conversation", person.id, "chat"))
        .select([
          "conversation.id",
          "account.displayName as name",
          sql<boolean>`exists (select 1 from visit v where v.conversation_id = conversation.id and v.status = 'completed')`.as(
            "visited",
          ),
        ])
        .orderBy("visited", "desc")
        .orderBy("conversation.lastMessageAt", (order) => order.desc().nullsLast())
        .limit(50)
        .execute();
      return { items };
    });
  });

  app.get("/me/deals", async (request) => {
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => {
      const rows = await asSystem(() =>
        trx
          .selectFrom("deal")
          .innerJoin("offer", "offer.id", "deal.offerId")
          .innerJoin("property", "property.id", "offer.propertyId")
          .innerJoin("locality", "locality.id", "property.localityId")
          .innerJoin("account as seller", "seller.id", "deal.sellerId")
          .leftJoin("account as buyer", "buyer.id", "deal.buyerId")
          .where((eb) => eb.or([eb("deal.sellerId", "=", person.id), eb("deal.buyerId", "=", person.id)]))
          .select([
            "deal.id",
            "deal.offerId",
            "deal.reason",
            "deal.sellerSaid",
            "deal.buyerSaid",
            "deal.byPaper",
            "deal.confirmedAt",
            "deal.counts",
            "deal.createdAt",
            sql<boolean>`deal.seller_id = ${person.id}`.as("mine"),
            sql<
              string | null
            >`case when deal.seller_id = ${person.id} then buyer.display_name else seller.display_name end`.as("other"),
            "offer.status as offerStatus",
            "property.type",
            "locality.nameEn",
            "locality.nameHi",
            sql<{
              result: string;
              note: string | null;
            } | null>`(select jsonb_build_object('result', p.result, 'note', p.note)
              from offer_paper p where p.offer_id = deal.offer_id and p.kind = 'deal' and deal.seller_id = ${person.id}
              order by p.created_at desc limit 1)`.as("paper"),
          ])
          .orderBy("deal.createdAt", "desc")
          .limit(100)
          .execute(),
      );
      const { rows: found } = await sql<{
        deals: number;
        byPaper: boolean;
        verified: boolean;
      }>`select deals, by_paper as "byPaper", verified_seller(${person.id}) as verified from confirmed_deals(${person.id})`.execute(
        trx,
      );
      return { items: rows, trust: found[0]! };
    });
  });

  app.post("/me/deals/:id", { config: { who: "restricted" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    const { answer } = z.object({ answer: z.enum(["yes", "no"]) }).parse(request.body);
    return change(request, (trx, person) =>
      asSystem(async () => {
        const deal = await trx
          .selectFrom("deal")
          .innerJoin("offer", "offer.id", "deal.offerId")
          .where("deal.id", "=", id)
          .where((eb) => eb.or([eb("deal.sellerId", "=", person.id), eb("deal.buyerId", "=", person.id)]))
          .select([
            "deal.offerId",
            "deal.sellerId",
            "deal.buyerId",
            "deal.sellerSaid",
            "deal.buyerSaid",
            "offer.status",
          ])
          .forUpdate(["deal", "offer"])
          .executeTakeFirst();
        if (!deal) throw new AppError("NOT_FOUND");
        const selling = deal.sellerId === person.id;
        if (selling ? deal.sellerSaid : deal.buyerSaid) throw new AppError("WRONG_STEP");
        const said = { seller: selling ? answer : deal.sellerSaid, buyer: selling ? deal.buyerSaid : answer };
        const agreed = said.seller === "yes" && said.buyer === "yes";
        await trx
          .updateTable("deal")
          .set({
            sellerSaid: said.seller,
            buyerSaid: said.buyer,
            // Without the seller the word of the buyer still confirms the deal, as the listing was closed by it.
            ...(agreed && { confirmedAt: now, counts: proves }),
          })
          .where("id", "=", id)
          .execute();
        if (agreed && !selling) {
          await notify(trx, deal.sellerId, "offers", "deal_confirmed", `deal:${id}:confirmed`, {
            dealId: id,
            page: "deals",
          });
        }
        // The buyer says it is theirs, and the seller still offers it.
        const open = ["checking", "live", "paused"].includes(deal.status);
        if (said.buyer === "yes" && said.seller === "no" && open) {
          await dispute(trx, id, deal);
        }
        return { answer, closeNow: selling && answer === "yes" && open };
      }),
    );
  });

  /** A registered deed or an agreement. Names, numbers and the price can be covered. */
  app.post("/me/deals/:id/paper", { config: { who: "active" } }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { documentId } = z.object({ documentId: z.uuid() }).parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const deal = await trx
        .selectFrom("deal")
        .where("id", "=", id)
        .where("sellerId", "=", person.id)
        .select(["offerId", "sellerSaid", "byPaper"])
        .executeTakeFirst();
      const document = await trx
        .selectFrom("document")
        .where("id", "=", documentId)
        .where("accountId", "=", person.id)
        .where("kind", "=", "checklist")
        .where("state", "in", ["checking", "ready"])
        .select("id")
        .executeTakeFirst();
      if (!deal || !document) throw new AppError("NOT_FOUND");
      const waits = await trx
        .selectFrom("offerPaper")
        .where("offerId", "=", deal.offerId)
        .where("kind", "=", "deal")
        .where("result", "=", "pending")
        .select("id")
        .executeTakeFirst();
      if (deal.sellerSaid !== "yes" || deal.byPaper || waits) throw new AppError("WRONG_STEP");
      return trx
        .insertInto("offerPaper")
        .values({ offerId: deal.offerId, kind: "deal", documentId })
        .returning(["id", "result"])
        .executeTakeFirstOrThrow();
    });
    return reply.status(201).send(saved);
  });
}

async function dispute(trx: Trx, id: string, deal: { offerId: string; sellerId: string; buyerId: string | null }) {
  await trx
    .insertInto("fraudSignal")
    .values({
      kind: "deal_disputed",
      accountId: deal.sellerId,
      offerId: deal.offerId,
      details: { buyerId: deal.buyerId } as Json,
      fingerprint: `deal_disputed|${id}`,
    })
    .onConflict((conflict) => conflict.column("fingerprint").doNothing())
    .execute();
  await setStatus(trx, deal.offerId, "paused", `${BY_STAFF}deal_disputed`);
  await notify(trx, deal.sellerId, "offers", "offer_hidden", `deal:${id}:disputed`, {
    offerId: deal.offerId,
    check: "deal_disputed",
  });
}
