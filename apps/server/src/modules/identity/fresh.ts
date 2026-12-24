import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asAccount, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, limit, type Person, signedIn } from "../../http.ts";
import { recordSecurity } from "../../security.ts";
import { settings } from "../../settings.ts";
import { canReach } from "../../sms.ts";
import { type Contact, sendCode, tryCode, useCode } from "./codes.ts";
import { ownContact } from "./shared.ts";

export const freshUntil = sql<Date>`now() + make_interval(mins => ${settings.freshMinutes})`;

/** Enough to recognise it, and no more, because the session may be in the wrong hands. */
export const masked = ({ kind, value }: Contact) =>
  kind === "phone" ? `******${value.slice(-4)}` : value.replace(/^(.).*(@.*)$/, "$1***$2");

/** Proof that the person is here, for changes that a thief with an open session must not make. */
export function fresh(app: FastifyInstance) {
  const { db } = app;

  const contactOf = async (person: Person): Promise<Contact> => {
    const own = await asAccount(db, person.id, ownContact);
    const ways: Contact[] = [
      ...(own.phone ? [{ kind: "phone" as const, value: own.phone }] : []),
      ...(own.email ? [{ kind: "email" as const, value: own.email }] : []),
    ];
    const way = ways.find(({ value }) => canReach(value)) ?? ways[0];
    if (!way) throw new AppError("NOT_FOUND");
    return way;
  };

  app.post("/auth/fresh/codes", async (request, reply) => {
    const person = signedIn(request);
    // By session, so a thief does not use up the tries of the owner.
    await limit(db, `fresh:${person.sessionId}`, settings.codes.perRequester, 3600);
    const to = await contactOf(person);
    await sendCode(db, request, reply, "fresh", to);
    return reply.status(202).send({ sentTo: masked(to) });
  });

  app.post("/auth/fresh", async (request, reply) => {
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(request.body);
    const person = signedIn(request);
    const { value } = await contactOf(person);
    const right = await tryCode(db, request, "fresh", value, code);
    if (!right) {
      await recordSecurity(db, request, "code_wrong", person.id, { by: "fresh_check" });
      throw new AppError("CODE_WRONG");
    }
    await change(request, async (trx) => {
      await useCode(trx, right);
      await trx.updateTable("session").set({ freshUntil }).where("id", "=", person.sessionId).execute();
    });
    return reply.status(204).send();
  });
}
