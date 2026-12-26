import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { bySystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, staff } from "../../http.ts";
import { settings } from "../../settings.ts";
import { askSecondPerson, reason, refuseOwnCase } from "./shared.ts";

const staffRole = z.enum(["reviewer", "support", "admin"]);
export type StaffRole = z.infer<typeof staffRole>;

export const endSessions = bySystem(endAll);
async function endAll(trx: Trx, accountId: string) {
  await trx
    .updateTable("session")
    .set({ revokedAt: now })
    .where("accountId", "=", accountId)
    .where("revokedAt", "is", null)
    .execute();
}

/** Two removals at the same time must not both count the same administrators. The server command takes it too. */
export async function keepEnoughAdmins(trx: Trx, leaving: string) {
  await sql`select pg_advisory_xact_lock(492002)`.execute(trx);
  const active = await trx
    .selectFrom("accountRole")
    .innerJoin("account", "account.id", "accountRole.accountId")
    .where("accountRole.role", "=", "admin")
    .where("account.status", "=", "active")
    .where("account.deleteAfter", "is", null)
    .select("account.id")
    .execute();
  if (active.some(({ id }) => id === leaving) && active.length <= settings.administrators) {
    throw new AppError("LAST_ADMIN");
  }
}

const holds = async (trx: Trx, accountId: string, role: StaffRole) =>
  Boolean(
    await trx
      .selectFrom("accountRole")
      .where("accountId", "=", accountId)
      .where("role", "=", role)
      .select("accountId")
      .executeTakeFirst(),
  );

export async function takeRole(trx: Trx, actorId: string, accountId: string, role: StaffRole, why: string) {
  if (role === "admin") await keepEnoughAdmins(trx, accountId);
  const gone = await trx
    .deleteFrom("accountRole")
    .where("accountId", "=", accountId)
    .where("role", "=", role)
    .returning("accountId")
    .executeTakeFirst();
  if (!gone) throw new AppError("NOT_FOUND");
  await endSessions(trx, accountId);
  await audit(trx, actorId, "role.revoke", { type: "account", id: accountId }, why, { role });
}

export function roles(app: FastifyInstance) {
  app.post("/staff/roles", async (request) => {
    staff(request, "admin");
    const body = z.object({ accountId: z.uuid(), role: staffRole, reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const account = await trx
        .selectFrom("account")
        .where("id", "=", body.accountId)
        .where("status", "!=", "deleted")
        .select("id")
        .executeTakeFirst();
      if (!account) throw new AppError("NOT_FOUND");
      return askSecondPerson(trx, person, `role.grant.${body.role}`, "account", body.accountId, body.reason);
    });
  });

  app.post("/staff/roles/remove", async (request) => {
    staff(request, "admin");
    const body = z.object({ accountId: z.uuid(), role: staffRole, reason }).parse(request.body);
    return change(request, async (trx, person) => {
      await refuseOwnCase(trx, person, body.accountId);
      // Refused here already, so that nobody is asked to approve what cannot be done.
      if (!(await holds(trx, body.accountId, body.role))) throw new AppError("NOT_FOUND");
      if (body.role === "admin") await keepEnoughAdmins(trx, body.accountId);
      return askSecondPerson(trx, person, `role.revoke.${body.role}`, "account", body.accountId, body.reason);
    });
  });
}
