import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asAccount, lock, now, sql, type Trx } from "../db.ts";
import { AppError } from "../errors.ts";
import { change, limit, type Person, signedIn } from "../http.ts";
import { settings } from "../settings.ts";

const topic = z.enum(["listing", "approval", "payment", "refund", "sign_in", "advert", "other"]);
const subject = z.string().trim().min(5).max(120);
export const body = z.string().trim().min(2).max(3000);
const HOUR = 3_600_000;

/** Within the hours in which staff call, in India time. */
const callAt = z.iso.datetime({ offset: true }).transform((value, ctx) => {
  const when = new Date(value);
  const { fromHour, toHour, daysAhead } = settings.care;
  const ahead = when.getTime() - Date.now();
  const india = new Date(when.getTime() + 5.5 * HOUR);
  const hour = india.getUTCHours() + india.getUTCMinutes() / 60;
  const code =
    ahead < 0
      ? "time_past"
      : ahead > daysAhead * 24 * HOUR
        ? "time_soon"
        : hour < fromHour || hour > toHour
          ? "call_hours"
          : null;
  if (!code) return when;
  ctx.addIssue({
    code: "custom",
    message: `Choose a time in the next ${daysAhead} days, from ${fromHour}:00 to ${toHour}:00`,
    params: { code, values: { days: daysAhead, from: fromHour, to: toHour } },
  });
  return z.NEVER;
});

const input = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("write"), topic, subject, body, offerId: z.uuid().optional() }),
  z.strictObject({ kind: z.literal("call"), topic, subject, callAt, offerId: z.uuid().optional() }),
]);

const byNumber = z.object({ number: z.coerce.number<string>().int().positive().max(1e12) });

async function mine(trx: Trx, person: Person, number: number) {
  const row = await trx
    .selectFrom("careRequest")
    .where("number", "=", number)
    .where("accountId", "=", person.id)
    .selectAll()
    .forUpdate()
    .executeTakeFirst();
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

export const messagesOf = (trx: Trx, requestId: string) =>
  trx
    .selectFrom("careMessage")
    .where("requestId", "=", requestId)
    .select(["id", "body", "fromStaff", "createdAt"])
    .orderBy("createdAt")
    .orderBy("id")
    .execute();

export const move = (trx: Trx, id: string, state: "open" | "answered" | "closed") =>
  trx.updateTable("careRequest").set({ state, updatedAt: now }).where("id", "=", id).execute();

/** Also one whose listing is still a draft, because that is when help is needed. */
const isOwner = async (trx: Trx, accountId: string) =>
  (await trx
    .selectFrom("offer")
    .where("sellerId", "=", accountId)
    .where("sellerRole", "=", "owner")
    .where("status", "!=", "removed")
    .select("id")
    .limit(1)
    .executeTakeFirst()) !== undefined;

/** Only an owner with a number, and one call at a time. */
async function mayAskCall(trx: Trx, person: Person) {
  if (!(await isOwner(trx, person.id))) throw new AppError("NOT_ALLOWED");
  const { rows } = await sql<{ phone: Buffer | null }>`select phone from own_contact()`.execute(trx);
  if (!rows[0]?.phone) throw new AppError("PHONE_NEEDED");
  await lock(trx, `care-call|${person.id}`);
  const waiting = await trx
    .selectFrom("careRequest")
    .where("accountId", "=", person.id)
    .where("kind", "=", "call")
    .where("state", "=", "open")
    .select("number")
    .executeTakeFirst();
  if (waiting) throw new AppError("CALL_WAITS", { extra: { number: waiting.number } });
}

export async function care(app: FastifyInstance) {
  const { db } = app;

  app.post("/me/care", { config: { who: "restricted" } }, async (request, reply) => {
    const given = input.parse(request.body);
    await limit(db, `care:${signedIn(request).id}`, settings.care.perDay, 86_400);
    const saved = await change(request, async (trx, person) => {
      if (given.offerId) {
        const own = await trx
          .selectFrom("offer")
          .where("id", "=", given.offerId)
          .where("sellerId", "=", person.id)
          .select("id")
          .executeTakeFirst();
        if (!own) throw new AppError("NOT_FOUND");
      }
      if (given.kind === "call") await mayAskCall(trx, person);
      const { id, ...row } = await trx
        .insertInto("careRequest")
        .values({
          accountId: person.id,
          kind: given.kind,
          topic: given.topic,
          subject: given.subject,
          offerId: given.offerId ?? null,
          callAt: given.kind === "call" ? given.callAt : null,
        })
        .returning(["id", "number", "state", "createdAt"])
        .executeTakeFirstOrThrow();
      if (given.kind === "write") {
        await trx
          .insertInto("careMessage")
          .values({ requestId: id, authorId: person.id, fromStaff: false, body: given.body })
          .execute();
      }
      return row;
    });
    return reply.status(201).send(saved);
  });

  app.get("/me/care", async (request) => {
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => ({
      items: await trx
        .selectFrom("careRequest")
        .where("accountId", "=", person.id)
        .select(["number", "kind", "topic", "subject", "state", "callAt", "createdAt", "updatedAt"])
        .orderBy("number", "desc")
        .limit(100)
        .execute(),
      mayCall: await isOwner(trx, person.id),
      hours: { from: settings.care.fromHour, to: settings.care.toHour, days: settings.care.daysAhead },
    }));
  });

  app.get("/me/care/:number", async (request) => {
    const person = signedIn(request);
    const { number } = byNumber.parse(request.params);
    return asAccount(db, person.id, async (trx) => {
      const { id, accountId: _account, calledBy: _staff, ...row } = await mine(trx, person, number);
      return { ...row, messages: await messagesOf(trx, id) };
    });
  });

  /** Another word on the same question. It opens again what was answered. */
  app.post("/me/care/:number/messages", { config: { who: "restricted" } }, async (request) => {
    const { number } = byNumber.parse(request.params);
    const given = z.strictObject({ body }).parse(request.body);
    await limit(db, `care-more:${signedIn(request).id}`, settings.care.messagesPerDay, 86_400);
    return change(request, async (trx, person) => {
      const row = await mine(trx, person, number);
      if (row.state === "closed" || row.kind === "call") throw new AppError("WRONG_STEP");
      await trx
        .insertInto("careMessage")
        .values({ requestId: row.id, authorId: person.id, fromStaff: false, body: given.body })
        .execute();
      await move(trx, row.id, "open");
      return { state: "open" };
    });
  });

  app.post("/me/care/:number/close", { config: { who: "restricted" } }, async (request) => {
    const { number } = byNumber.parse(request.params);
    return change(request, async (trx, person) => {
      const row = await mine(trx, person, number);
      if (row.state === "closed") throw new AppError("WRONG_STEP");
      await move(trx, row.id, "closed");
      return { state: "closed" };
    });
  });
}
