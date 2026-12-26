import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { sql, type Trx } from "../../db.ts";
import type { RoleName } from "../../db-types.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { lift, restrict } from "../../standing.ts";
import { accountOf, contact } from "../identity.ts";
import { keepEnoughAdmins } from "./roles.ts";
import { askSecondPerson, reason, refuseOwnCase, staffRoles } from "./shared.ts";

/** A second person has looked at a restriction and leaves it in place. */
async function keepRestriction(trx: Trx, by: string, id: string, until: Date | string | null, why: string) {
  if (!until) throw new AppError("WRONG_STEP");
  const made = await trx
    .selectFrom("auditEvent")
    .where("subjectType", "=", "account")
    .where("subjectId", "=", id)
    .where("action", "=", "account.restrict")
    .orderBy("id", "desc")
    .select("actorId")
    .executeTakeFirst();
  if (made?.actorId === by) throw new AppError("SECOND_PERSON");
  await trx.updateTable("account").set({ restrictedUntil: null }).where("id", "=", id).execute();
  await audit(trx, by, "account.review", { type: "account", id }, why);
}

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
          "restrictedReason",
          "restrictedUntil",
          sql<
            RoleName[]
          >`array(select role::text from account_role where account_id = ${eb.ref("account.id")} order by role)`.as(
            "roles",
          ),
          sql<string[]>`array(
            select distinct kind from verification where account_id = ${eb.ref("account.id")} and result = 'passed'
              and (expires_at is null or expires_at > now())
          )`.as("checks"),
          sql<number>`(select count(*) from offer where seller_id = ${eb.ref("account.id")} and status = 'live')`.as(
            "liveOffers",
          ),
          sql<number>`(
            select count(distinct (subject_id, category, resolved_at)) from complaint where outcome = 'upheld' and category not in ('account', 'removal', 'decision')
              and (subject_id = ${eb.ref("account.id")}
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
      const account = await trx
        .selectFrom("account")
        .where("id", "=", id)
        .where("status", "in", ["active", "restricted", "suspended"])
        .select(["status", "restrictedUntil"])
        .forUpdate()
        .executeTakeFirst();
      if (!account) throw new AppError("NOT_FOUND");
      if (account.status === "suspended") {
        if (body.action === "suspend") throw new AppError("WRONG_STEP");
        // Lifting a ban, or making it a restriction, needs a second person as the ban did.
        return askSecondPerson(trx, person, `account.${body.action}`, "account", id, body.reason);
      }
      // A ban takes away a person's livelihood here, so one reviewer is not enough.
      if (body.action === "suspend") return askSecondPerson(trx, person, "account.suspend", "account", id, body.reason);

      const change = { actor: person.id, reason: body.reason };
      const roles = await staffRoles(trx, id);
      // A restriction takes staff access away at once, so no reviewer decides alone about a colleague.
      if (roles.length && !person.roles.includes("admin")) throw new AppError("NOT_ALLOWED");
      if (body.action === "restore") {
        if (roles.length && account.status === "restricted") {
          return askSecondPerson(trx, person, "account.restore", "account", id, body.reason);
        }
        if (!(await lift(trx, id, change))) throw new AppError("WRONG_STEP");
        return { status: "active" };
      }
      if (account.status === "active") {
        if (roles.length) {
          if (roles.includes("admin")) await keepEnoughAdmins(trx, id);
          return askSecondPerson(trx, person, "account.restrict", "account", id, body.reason);
        }
        await restrict(trx, id, { ...change, review: true });
      } else await keepRestriction(trx, person.id, id, account.restrictedUntil, body.reason);
      return { status: "restricted" };
    });
  });

  /** Restrictions that a person has still to look at, the most urgent first. */
  app.get("/staff/restrictions", async (request) => {
    staff(request, "reviewer");
    const items = await db
      .selectFrom("account")
      .where("status", "=", "restricted")
      .where("restrictedUntil", "is not", null)
      .select(["id", "displayName", "restrictedReason as reason", "restrictedUntil as until"])
      .orderBy("restrictedUntil")
      .limit(100)
      .execute();
    return { items };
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
