import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { newToken, sha256 } from "../../crypto.ts";
import { asAccount, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, limit, signedIn } from "../../http.ts";
import { announce } from "../../live.ts";
import { notify } from "../../notify.ts";
import { member, needIdentity, refuseBlocked } from "./shared.ts";

export function visits(app: FastifyInstance) {
  const { db } = app;

  // Visits ------------------------------------------------------------------

  const visitTime = z.iso.datetime({ offset: true }).transform((value, ctx) => {
    const time = new Date(value);
    const ahead = time.getTime() - Date.now();
    if (ahead < 30 * 60_000 || ahead > 90 * 86_400_000) {
      ctx.addIssue({ code: "custom", message: "Choose a time from 30 minutes to 90 days from now" });
      return z.NEVER;
    }
    return time;
  });

  const tellVisit = async (
    trx: Trx,
    conversation: Awaited<ReturnType<typeof member>>,
    visit: { id: string; status: string },
  ) => {
    await announce(trx, {
      type: "visit.changed",
      to: [conversation.buyerId, conversation.sellerId],
      data: { conversationId: conversation.id, visitId: visit.id, status: visit.status },
    });
    await notify(
      trx,
      conversation.otherId,
      "visits",
      `visit_${visit.status}`,
      `visit:${visit.id}:${visit.status}:${Date.now()}`,
      {
        conversationId: conversation.id,
      },
    );
  };

  app.post("/conversations/:id/visits", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { startsAt } = z.object({ startsAt: visitTime }).parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const conversation = await member(trx, person, id);
      await refuseBlocked(trx, person.id, conversation.otherId);
      const visit = await trx
        .insertInto("visit")
        .values({ conversationId: id, startsAt, proposedBy: person.id })
        .returning(["id", "startsAt", "status", "proposedBy"])
        .executeTakeFirstOrThrow();
      await tellVisit(trx, conversation, visit);
      return visit;
    });
    return reply.status(201).send(saved);
  });

  app.get("/me/visits", async (request) => {
    const person = signedIn(request);
    const items = await asAccount(db, person.id, (trx) =>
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
        .select((eb) => [
          "visit.id",
          "visit.startsAt",
          "visit.status",
          "visit.proposedBy",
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
    return { items };
  });

  app.post("/visits/:id/:action", async (request) => {
    const { id, action } = z
      .object({ id: z.uuid(), action: z.enum(["confirm", "change", "cancel", "complete", "no-show"]) })
      .parse(request.params);
    const body = z.object({ startsAt: visitTime.optional() }).parse(request.body ?? {});
    return change(request, async (trx, person) => {
      const visit = await trx.selectFrom("visit").where("id", "=", id).selectAll().forUpdate().executeTakeFirst();
      if (!visit) throw new AppError("NOT_FOUND");
      const conversation = await member(trx, person, visit.conversationId);
      const begun = visit.startsAt.getTime() < Date.now();
      const step = () => {
        if (action === "confirm") {
          // A proposal is one side's wish. Only the other side can turn it into a visit.
          return visit.status === "proposed" && visit.proposedBy !== person.id && !begun
            ? { status: "confirmed" }
            : null;
        }
        if (action === "change") {
          return ["proposed", "confirmed"].includes(visit.status) && body.startsAt
            ? { status: "proposed", startsAt: body.startsAt, proposedBy: person.id }
            : null;
        }
        if (action === "cancel")
          return ["proposed", "confirmed"].includes(visit.status) ? { status: "cancelled" } : null;
        return visit.status === "confirmed" && begun
          ? { status: action === "complete" ? "completed" : "no_show" }
          : null;
      };
      const next = step();
      if (!next) throw new AppError("WRONG_STEP");
      if (action === "confirm") {
        await refuseBlocked(trx, person.id, conversation.otherId);
        await needIdentity(trx, person.id, conversation.otherId);
      }
      const saved = await trx
        .updateTable("visit")
        .set(next)
        .where("id", "=", id)
        .returning(["id", "startsAt", "status", "proposedBy"])
        .executeTakeFirstOrThrow();
      if (action !== "confirm") await trx.deleteFrom("visitShare").where("visitId", "=", id).execute();
      await tellVisit(trx, conversation, saved);
      return saved;
    });
  });

  app.post("/visits/:id/share", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const token = newToken();
    const saved = await change(request, async (trx, person) => {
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
    await limit(db, `shared:${request.ip}`, 120, 3600);
    const { rows } = await sql<Record<string, unknown>>`select * from shared_visit(${sha256(token)})`.execute(db);
    if (!rows[0]) throw new AppError("NOT_FOUND");
    return rows[0];
  });
}
