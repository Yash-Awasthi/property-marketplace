import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asAccount } from "../../db.ts";
import { change, signedIn } from "../../http.ts";
import { restrictionOf } from "../../restriction.ts";
import { storageOf } from "../../storage.ts";
import { language, noticeNeeded } from "./shared.ts";

export function profile(app: FastifyInstance) {
  const { db } = app;

  app.get("/me", async (request) => {
    const person = signedIn(request);
    const checks = await db
      .selectFrom("verification")
      .where("accountId", "=", person.id)
      .distinctOn("kind")
      .select(["kind", "result", "checkedAt", "expiresAt"])
      .orderBy("kind")
      .orderBy("createdAt", "desc")
      .execute();
    const settings = await db
      .selectFrom("account")
      .where("id", "=", person.id)
      .select(["quietFrom", "quietTo"])
      .executeTakeFirstOrThrow();
    return {
      id: person.id,
      name: person.name,
      language: person.language,
      roles: person.roles,
      checks,
      ...settings,
      ...(await restrictionOf(db, person)),
      noticeNeeded: person.state !== "suspended" && (await noticeNeeded(db, person.id)),
      storage: await asAccount(db, person.id, (trx) => storageOf(trx, person.id)),
    };
  });

  app.patch("/me", async (request) => {
    const body = z
      .object({
        name: z.string().trim().min(1).max(80),
        language,
        quietFrom: z.int().min(0).max(23),
        quietTo: z.int().min(0).max(23),
      })
      .partial()
      .strict()
      .parse(request.body);
    return change(request, (trx, person) =>
      trx
        .updateTable("account")
        .set({ displayName: body.name, language: body.language, quietFrom: body.quietFrom, quietTo: body.quietTo })
        .where("id", "=", person.id)
        .returning(["displayName as name", "language", "quietFrom", "quietTo"])
        .executeTakeFirstOrThrow(),
    );
  });
}
