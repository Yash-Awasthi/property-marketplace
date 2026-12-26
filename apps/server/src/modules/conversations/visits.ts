import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { newToken, sha256 } from "../../crypto.ts";
import { asAccount, lock, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, limit, signedIn, staff } from "../../http.ts";
import { addressOf } from "../../limits.ts";
import { announce } from "../../live.ts";
import { notify } from "../../notify.ts";
import { sellsAs } from "../../office.ts";
import { settings } from "../../settings.ts";
import { countVisit, moveLead } from "../leads.ts";
import { needProof } from "./calls.ts";
import { everyone, member, refuseBlockedChat, refuseClosed } from "./shared.ts";

const SHOWN = ["id", "startsAt", "status", "proposedBy", "buyerSaid", "sellerSaid"] as const;

interface Shown {
  id: string;
  status: string;
}

/** Buyer first. Row rules hide the chat from staff, who learn only its two members. */
const sides = sql<{ id: string; name: string }[]>`(
  select json_agg(json_build_object('id', a.id, 'name', a.display_name) order by m.n)
  from members_of(visit.conversation_id) with ordinality as m(id, n) join account a on a.id = m.id
)`;

async function announceVisit(trx: Trx, conversationId: string, members: string[], visit: Shown) {
  await announce(trx, {
    type: "visit.changed",
    to: members,
    data: { conversationId, visitId: visit.id, status: visit.status },
  });
}

const tell = (trx: Trx, accountId: string, conversationId: string, template: string, dedupe: string) =>
  notify(trx, accountId, "visits", template, dedupe, { conversationId });

/** After a block. The other side reads the usual notice of a cancelled visit, or would travel for nothing. */
export async function cancelVisitsWith(trx: Trx, blockerId: string, blockedId: string) {
  const pair = [blockerId, blockedId];
  const rows = await trx
    .updateTable("visit")
    .from("conversation")
    .whereRef("conversation.id", "=", "visit.conversationId")
    .where("conversation.buyerId", "in", pair)
    .where("conversation.sellerId", "in", pair)
    .where("visit.status", "in", ["proposed", "confirmed"])
    .where("visit.startsAt", ">", now)
    .set({ status: "cancelled" })
    .returning([
      "visit.id",
      "visit.status",
      "conversation.id as chatId",
      "conversation.buyerId",
      "conversation.sellerId",
      "conversation.organisationId",
    ])
    .execute();
  for (const visit of rows) {
    await trx.deleteFrom("visitShare").where("visitId", "=", visit.id).execute();
    await announceVisit(trx, visit.chatId, await everyone(trx, visit), visit);
    await tell(trx, blockedId, visit.chatId, "visit_cancelled", `visit:${visit.id}:visit_cancelled`);
  }
}

export function visits(app: FastifyInstance) {
  const { db } = app;

  // Visits ------------------------------------------------------------------

  const visitTime = z.iso.datetime({ offset: true }).transform((value, ctx) => {
    const time = new Date(value);
    const ahead = time.getTime() - Date.now();
    if (ahead < 30 * 60_000 || ahead > 90 * 86_400_000) {
      ctx.addIssue({
        code: "custom",
        message: "Choose a time from 30 minutes to 90 days from now",
        params: { code: ahead < 30 * 60_000 ? "time_past" : "time_soon", values: { days: 90 } },
      });
      return z.NEVER;
    }
    return time;
  });

  /** Proposals and changes of time count together, because each can send a notice. */
  const countProposal = (accountId: string) => limit(db, `visit:${accountId}`, settings.visits.proposalsPerDay, 86_400);

  app.post("/conversations/:id/visits", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { startsAt } = z.object({ startsAt: visitTime }).parse(request.body);
    await countProposal(signedIn(request).id);
    const saved = await change(request, async (trx, person) => {
      const conversation = await member(trx, person, id);
      await refuseBlockedChat(trx, person, conversation);
      await refuseClosed(trx, id);
      await lock(trx, `visit|${id}`);
      const open = await trx
        .selectFrom("visit")
        .where("conversationId", "=", id)
        .where("status", "in", ["proposed", "confirmed"])
        .where("startsAt", ">", now)
        .select("id")
        .limit(1)
        .executeTakeFirst();
      if (open) throw new AppError("WRONG_STEP");
      const visit = await trx
        .insertInto("visit")
        .values({ conversationId: id, startsAt, proposedBy: person.id })
        .returning(SHOWN)
        .executeTakeFirstOrThrow();
      await moveLead(trx, id);
      await announceVisit(trx, id, await everyone(trx, conversation), visit);
      await tell(trx, conversation.otherId, id, "visit_proposed", `visit:${visit.id}:proposed`);
      return visit;
    });
    return reply.status(201).send(saved);
  });

  app.get("/me/visits", async (request) => {
    const person = signedIn(request);
    const rows = await asAccount(db, person.id, (trx) =>
      trx
        .selectFrom("visit")
        .innerJoin("conversation", "conversation.id", "visit.conversationId")
        .innerJoin("offer", "offer.id", "conversation.offerId")
        .innerJoin("property", "property.id", "offer.propertyId")
        .innerJoin("account as other", (join) =>
          join.on(
            "other.id",
            "=",
            sql`case when conversation.buyer_id = ${person.id} then conversation.seller_id else conversation.buyer_id end`,
          ),
        )
        .where((eb) => eb.or([eb("conversation.buyerId", "=", person.id), sellsAs("conversation", person.id, "chat")]))
        .select((eb) => [
          "visit.id",
          "visit.startsAt",
          "visit.status",
          "visit.proposedBy",
          "visit.buyerSaid",
          "visit.sellerSaid",
          "visit.saidAt",
          "conversation.buyerId",
          "conversation.sellerId",
          "conversation.id as conversationId",
          "property.id as propertyId",
          "property.typedAddress",
          "property.latitude",
          "property.longitude",
          "other.displayName as otherName",
          eb
            .exists(
              eb
                .selectFrom("review")
                .whereRef("review.visitId", "=", "visit.id")
                .where("review.authorId", "=", person.id)
                .select("review.id"),
            )
            .as("reviewed"),
        ])
        .orderBy("visit.startsAt", "desc")
        .limit(100)
        .execute(),
    );
    const items = rows.map(({ buyerId, sellerId, saidAt, ...visit }) => ({
      ...visit,
      side: buyerId === person.id ? "buyer" : "seller",
      askedByUs: (visit.proposedBy === buyerId) === (buyerId === person.id),
      colleague: buyerId !== person.id && sellerId !== person.id,
      /** Until then the other side can still answer. Afterwards the first answer counts. */
      answerBy:
        visit.status === "confirmed" && saidAt
          ? new Date(saidAt.getTime() + settings.visits.objectHours * 3_600_000)
          : null,
    }));
    return { items };
  });

  app.post("/visits/:id/:action", async (request) => {
    const { id, action } = z
      .object({ id: z.uuid(), action: z.enum(["confirm", "change", "cancel", "complete", "no-show"]) })
      .parse(request.params);
    const body = z.object({ startsAt: visitTime.optional() }).parse(request.body ?? {});
    if (action === "change") await countProposal(signedIn(request).id);
    return change(request, async (trx, person) => {
      const visit = await trx.selectFrom("visit").where("id", "=", id).selectAll().forUpdate().executeTakeFirst();
      if (!visit) throw new AppError("NOT_FOUND");
      const conversation = await member(trx, person, visit.conversationId);
      const begun = visit.startsAt.getTime() <= Date.now();
      const open = visit.status === "proposed" || visit.status === "confirmed";
      // Whoever of an office asked, it was the seller's side.
      const askedByUs = (visit.proposedBy === conversation.buyerId) === conversation.mine;
      const mine = conversation.mine ? "buyerSaid" : "sellerSaid";
      const theirs = conversation.mine ? "sellerSaid" : "buyerSaid";
      const answer = action === "complete" ? "yes" : "no";
      const step = () => {
        if (action === "confirm") {
          // A proposal is one side's wish. Only the other side can turn it into a visit.
          if (visit.status !== "proposed" || askedByUs) return null;
          if (begun) throw new AppError("VISIT_STARTED");
          return { status: "confirmed" };
        }
        if (action === "change") {
          if (!open || !body.startsAt) return null;
          if (begun) throw new AppError("VISIT_STARTED");
          return { status: "proposed", startsAt: body.startsAt, proposedBy: person.id };
        }
        if (action === "cancel") {
          if (!open) return null;
          // A proposal that nobody accepted was never a visit, so it can still be cleared away.
          if (begun && visit.status === "confirmed") throw new AppError("VISIT_STARTED");
          return { status: "cancelled" };
        }
        const late = visit.saidAt && Date.now() - visit.saidAt.getTime() > settings.visits.objectHours * 3_600_000;
        if (visit.status !== "confirmed" || !begun || visit[mine] || late) return null;
        // The seller of this day is the one the buyer met.
        if (!visit[theirs]) return { [mine]: answer, saidAt: new Date(), sellerId: conversation.sellerId };
        const agreed = answer === "yes" ? "completed" : "no_show";
        return { [mine]: answer, status: visit[theirs] === answer ? agreed : "disputed" };
      };
      const next = step();
      if (!next) throw new AppError("WRONG_STEP");
      if (action === "confirm" || action === "change") await refuseBlockedChat(trx, person, conversation);
      if (action === "confirm") await needProof(trx, conversation);
      if (action === "change") await refuseClosed(trx, conversation.id);
      const saved = await trx
        .updateTable("visit")
        .set(next)
        .where("id", "=", id)
        .returning(SHOWN)
        .executeTakeFirstOrThrow();
      if (action === "confirm") {
        await moveLead(trx, conversation.id);
        await countVisit(trx, conversation.buyerId, conversation.id);
      }
      // A safety link ends with the plan it was made for. One answer of two leaves the other side's link.
      if (action !== "confirm" && saved.status !== "confirmed") {
        await trx.deleteFrom("visitShare").where("visitId", "=", id).execute();
      }
      await announceVisit(trx, conversation.id, await everyone(trx, conversation), saved);
      // Several changes of one unanswered proposal by the same side are one notice.
      const sameGroup = action === "change" && visit.status === "proposed" && askedByUs;
      if (!sameGroup) {
        const template = saved.status === "confirmed" && action !== "confirm" ? "visit_say" : `visit_${saved.status}`;
        // A time can be moved and accepted more than once, and each time is news.
        const dedupe = action === "change" || action === "confirm" ? `${template}:${Date.now()}` : template;
        await tell(trx, conversation.otherId, conversation.id, template, `visit:${id}:${dedupe}`);
      }
      return saved;
    });
  });

  app.post("/visits/:id/share", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const token = newToken();
    const person = signedIn(request);
    // Not `change`: the answer it keeps for a repeated request would hold the link in clear.
    const saved = await asAccount(db, person.id, async (trx) => {
      const visit = await trx.selectFrom("visit").where("id", "=", id).selectAll().executeTakeFirst();
      if (!visit) throw new AppError("NOT_FOUND");
      await member(trx, person, visit.conversationId);
      if (visit.status !== "confirmed") throw new AppError("WRONG_STEP");
      return {
        token,
        ...(await trx
          .insertInto("visitShare")
          .values({
            visitId: id,
            accountId: person.id,
            tokenHash: sha256(token),
            expiresAt: new Date(visit.startsAt.getTime() + 3 * 3_600_000),
          })
          .returning("expiresAt")
          .executeTakeFirstOrThrow()),
      };
    });
    return reply.status(201).send(saved);
  });

  app.get("/shared-visits/:token", async (request) => {
    const { token } = z.object({ token: z.string().max(60) }).parse(request.params);
    await limit(db, `shared:${addressOf(request)}`, 120, 3600);
    const { rows } = await sql<Record<string, unknown>>`select * from shared_visit(${sha256(token)})`.execute(db);
    if (!rows[0]) throw new AppError("NOT_FOUND");
    return rows[0];
  });

  // Different answers -------------------------------------------------------

  app.get("/staff/visits", async (request) => {
    const person = staff(request, "reviewer");
    const items = await asAccount(db, person.id, (trx) =>
      trx
        .selectFrom("visit")
        .where("status", "=", "disputed")
        .select(["id", "conversationId", "startsAt", "saidAt", "buyerSaid", "sellerSaid", sides.as("sides")])
        .orderBy("saidAt")
        .limit(100)
        .execute(),
    );
    return { items: items.map(({ sides: [buyer, seller], ...visit }) => ({ ...visit, buyer, seller })) };
  });

  app.post("/staff/visits/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z
      .object({ result: z.enum(["completed", "no_show"]), reason: z.string().trim().min(3).max(500) })
      .parse(request.body);
    return change(request, async (trx, person) => {
      const visit = await trx
        .selectFrom("visit")
        .where("id", "=", id)
        .select(["conversationId", "status", sides.as("sides")])
        .forUpdate()
        .executeTakeFirst();
      if (!visit) throw new AppError("NOT_FOUND");
      const members = visit.sides.map((side) => side.id);
      if (members.includes(person.id)) throw new AppError("NOT_ALLOWED");
      if (visit.status !== "disputed") throw new AppError("WRONG_STEP");
      const saved = await trx
        .updateTable("visit")
        .set({ status: body.result })
        .where("id", "=", id)
        .returning(SHOWN)
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "visit.decide", { type: "visit", id }, body.reason, { result: body.result });
      await announceVisit(trx, visit.conversationId, members, saved);
      for (const accountId of members) {
        await tell(trx, accountId, visit.conversationId, `visit_${body.result}`, `visit:${id}:visit_${body.result}`);
      }
      return saved;
    });
  });
}
