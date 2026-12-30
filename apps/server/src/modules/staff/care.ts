import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { decrypt } from "../../crypto.ts";
import { asAccount, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, type Person, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { settings } from "../../settings.ts";
import { body, messagesOf, move } from "../care.ts";
import { CATEGORIES } from "../trust.ts";
import { reason, refuseOwnCase } from "./shared.ts";

/** An open question for staff, never one of their own. */
async function openCase(trx: Trx, person: Person, id: string, kind?: "call") {
  const row = await trx.selectFrom("careRequest").where("id", "=", id).selectAll().forUpdate().executeTakeFirst();
  if (!row) throw new AppError("NOT_FOUND");
  await refuseOwnCase(trx, person, row.accountId);
  if (row.state === "closed" || (kind && row.kind !== kind)) throw new AppError("WRONG_STEP");
  return row;
}

export function careCases(app: FastifyInstance) {
  const { db } = app;

  app.get("/staff/care/:id", async (request) => {
    const person = staff(request, "support", "reviewer");
    const { id } = idParam.parse(request.params);
    return asAccount(db, person.id, async (trx) => {
      const row = await trx.selectFrom("careRequest").where("id", "=", id).select("accountId").executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, row.accountId);
      return { messages: await messagesOf(trx, id) };
    });
  });

  app.post("/staff/care/:id/answer", async (request) => {
    staff(request, "support", "reviewer");
    const { id } = idParam.parse(request.params);
    const given = z.strictObject({ body, close: z.boolean().default(false) }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await openCase(trx, person, id);
      if (row.kind === "call") throw new AppError("WRONG_STEP");
      const said = await trx
        .insertInto("careMessage")
        .values({ requestId: id, authorId: person.id, fromStaff: true, body: given.body })
        .returning("id")
        .executeTakeFirstOrThrow();
      const state = given.close ? "closed" : "answered";
      await move(trx, id, state);
      await audit(trx, person.id, "care.answer", { type: "care", id }, null, { state });
      await notify(trx, row.accountId, "complaints", "care_answered", `care:${said.id}`, {
        page: `care/${row.number}`,
      });
      return { state };
    });
  });

  /** The number of the owner, only for the one who took the call, and each look is recorded. */
  app.post("/staff/care/:id/number", async (request) => {
    staff(request, "support", "reviewer");
    const { id } = idParam.parse(request.params);
    return change(request, async (trx, person) => {
      const row = await openCase(trx, person, id, "call");
      const { rows } = await sql<{ phone: Buffer | null }>`select care_number(${id}::uuid) as phone`.execute(trx);
      const phone = rows[0]?.phone;
      if (!phone) throw new AppError("WRONG_STEP");
      await trx.updateTable("careRequest").set({ calledBy: person.id }).where("id", "=", id).execute();
      await audit(trx, person.id, "care.number", { type: "account", id: row.accountId }, null, { request: row.number });
      return { phone: decrypt(phone) };
    });
  });

  app.post("/staff/care/:id/called", async (request) => {
    staff(request, "support", "reviewer");
    const { id } = idParam.parse(request.params);
    const given = z.strictObject({ reached: z.boolean(), reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await openCase(trx, person, id, "call");
      if (row.calledBy !== person.id) throw new AppError("WRONG_STEP");
      await move(trx, id, "closed");
      await audit(trx, person.id, "care.called", { type: "care", id }, given.reason, { reached: given.reached });
      const template = given.reached ? "care_called" : "care_missed";
      await notify(trx, row.accountId, "complaints", template, `care-called:${id}`, { page: "care" });
      return { state: "closed" };
    });
  });

  /** What turns out to be a complaint about somebody gets the deadline of a report. */
  app.post("/staff/care/:id/report", async (request) => {
    staff(request, "support", "reviewer");
    const { id } = idParam.parse(request.params);
    const categories = Object.keys(CATEGORIES) as [keyof typeof CATEGORIES, ...(keyof typeof CATEGORIES)[]];
    const given = z.strictObject({ category: z.enum(categories), reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await openCase(trx, person, id);
      const words = (await messagesOf(trx, id)).filter((one) => !one.fromStaff).map((one) => one.body);
      const hours = CATEGORIES[given.category];
      const { number } = await asSystem(() =>
        trx
          .insertInto("complaint")
          .values({
            raisedBy: row.accountId,
            category: given.category,
            subjectType: "service",
            description: [row.subject, ...words].join("\n").slice(0, 5000),
            acknowledgeBy: sql<Date>`now() + make_interval(hours => ${Math.min(hours, settings.complaint.acknowledgeHours)})`,
            resolveBy: sql<Date>`now() + make_interval(hours => ${hours})`,
            acknowledgedAt: now,
          })
          .returning("number")
          .executeTakeFirstOrThrow(),
      );
      await move(trx, id, "closed");
      await audit(trx, person.id, "care.report", { type: "care", id }, given.reason, { number });
      await notify(trx, row.accountId, "complaints", "complaint_received", `care-report:${id}`, { number });
      return { number };
    });
  });
}
