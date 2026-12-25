import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { change, languageOf, signedIn } from "../../http.ts";
import { NOTICE_VERSION } from "../../settings.ts";

export const PURPOSES = ["service", "alerts", "marketing"] as const;

export function consents(app: FastifyInstance) {
  const { db } = app;

  app.get("/me/consents", async (request) => {
    const person = signedIn(request);
    const rows = await db
      .selectFrom("consent")
      .where("accountId", "=", person.id)
      .distinctOn("purpose")
      .select(["purpose", "given", "recordedAt"])
      .orderBy("purpose")
      .orderBy("recordedAt", "desc")
      .execute();
    return {
      items: PURPOSES.map((purpose) => {
        const row = rows.find((found) => found.purpose === purpose);
        // Not asked counts as no.
        if (!row) return { purpose, given: false, answer: "not_asked" };
        return { ...row, answer: row.given ? "yes" : "no" };
      }),
    };
  });

  app.post("/me/consents", async (request, reply) => {
    const body = z.object({ purpose: z.enum(PURPOSES), given: z.boolean() }).parse(request.body);
    await change(request, (trx, person) =>
      trx
        .insertInto("consent")
        .values({
          accountId: person.id,
          ...body,
          noticeVersion: NOTICE_VERSION,
          // The language in which the notice was read.
          language: languageOf(request) === "hi" ? "hi" : "en",
        })
        .execute(),
    );
    return reply.status(204).send();
  });
}
