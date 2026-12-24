import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { sql } from "../../db.ts";
import type { RoleName } from "../../db-types.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { accountOf, contact } from "../identity.ts";
import { askSecondPerson, reason, refuseOwnCase } from "./shared.ts";

export function accounts(app: FastifyInstance) {
  const { db } = app;

  /** Finds one person by their exact number, email or id. Every look is recorded. */
  app.post("/staff/accounts/find", async (request) => {
    staff(request, "reviewer", "support");
    const body = z.object({ who: z.union([z.uuid(), contact]), reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const id = typeof body.who === "string" ? body.who : await accountOf(trx, body.who.value);
      if (!id) throw new AppError("NOT_FOUND");
      const row = await trx
        .selectFrom("account")
        .where("id", "=", id)
        .select((eb) => [
          "id",
          "displayName",
          "status",
          "createdAt",
          sql<
            RoleName[]
          >`array(select role from account_role where account_id = ${eb.ref("account.id")} order by role)`.as("roles"),
          sql<string[]>`array(
            select distinct kind from verification where account_id = ${eb.ref("account.id")} and result = 'passed'
              and (expires_at is null or expires_at > now())
          )`.as("checks"),
          sql<number>`(select count(*) from offer where seller_id = ${eb.ref("account.id")} and status = 'live')`.as(
            "liveOffers",
          ),
          sql<number>`(
            select count(*) from complaint where outcome = 'upheld' and (subject_id = ${eb.ref("account.id")}
              or subject_id in (select id from offer where seller_id = ${eb.ref("account.id")}))
          )`.as("upheldReports"),
        ])
        .executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await audit(trx, person.id, "account.find", { type: "account", id: row.id }, body.reason);
      return row;
    });
  });

  app.post("/staff/accounts/:id/action", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ action: z.enum(["restrict", "suspend", "restore"]), reason }).parse(request.body);
    return change(request, async (trx, person) => {
      await refuseOwnCase(trx, person, id);
      // A ban takes away a person's livelihood here, so one reviewer is not enough.
      if (body.action === "suspend") return askSecondPerson(trx, person, "account.suspend", "account", id, body.reason);
      const changed = await trx
        .updateTable("account")
        .set({ status: body.action === "restrict" ? "restricted" : "active" })
        .where("id", "=", id)
        .where("status", "in", ["active", "restricted", "suspended"])
        .returning("status")
        .executeTakeFirst();
      if (!changed) throw new AppError("NOT_FOUND");
      await audit(trx, person.id, `account.${body.action}`, { type: "account", id }, body.reason);
      return changed;
    });
  });

  app.get("/staff/accounts/:id/payments", async (request) => {
    staff(request, "admin");
    const { id } = idParam.parse(request.params);
    const items = await db
      .selectFrom("payment")
      .where("accountId", "=", id)
      .select((eb) => [
        "id",
        "amountPaise",
        "status",
        "createdAt",
        sql<number>`(select coalesce(sum(amount_paise), 0) from refund where payment_id = ${eb.ref("payment.id")} and status != 'failed')`.as(
          "refundedPaise",
        ),
      ])
      .orderBy("createdAt", "desc")
      .limit(50)
      .execute();
    return { items };
  });
}
