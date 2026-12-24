import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AppError } from "../../errors.ts";
import { change, idParam } from "../../http.ts";
import { OPEN, ownOffer } from "./shared.ts";

export async function appointments(app: FastifyInstance) {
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
