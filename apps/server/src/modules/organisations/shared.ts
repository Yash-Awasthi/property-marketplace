import { z } from "zod";
import { bySystem } from "../../acting.ts";
import { lock, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import type { Person } from "../../http.ts";

export type Role = "owner" | "manager" | "member";

export const rights = z.strictObject({
  mayList: z.boolean(),
  mayChat: z.boolean(),
  mayNumbers: z.boolean(),
});

/** The person's place in their office. Locks the office, so that two changes cannot both take the last owner. */
export const placeOf = bySystem(async (trx: Trx, person: Person, change = true) => {
  const find = () =>
    trx
      .selectFrom("organisationMember")
      .innerJoin("organisation", "organisation.id", "organisationMember.organisationId")
      .where("organisationMember.accountId", "=", person.id)
      .where("organisationMember.leftAt", "is", null)
      .where("organisation.closedAt", "is", null)
      .select([
        "organisation.id",
        "organisation.name",
        "organisation.kind",
        "organisation.createdAt",
        "organisationMember.role",
        "organisationMember.mayList",
        "organisationMember.mayChat",
        "organisationMember.mayNumbers",
      ])
      .executeTakeFirst();
  const place = await find();
  if (!place) throw new AppError("NOT_FOUND");
  if (!change) return place;
  await lock(trx, `office|${place.id}`);
  const still = await find();
  if (still?.id !== place.id) throw new AppError("NOT_FOUND");
  return still;
});
export type Place = Awaited<ReturnType<typeof placeOf>>;

export function needLeader(place: { role: string }) {
  if (place.role === "member") throw new AppError("OFFICE_RIGHT");
}

/** Of a member: the identity check holds today. */
export const identityChecked = sql<boolean>`exists (select 1 from verification v where v.account_id = account.id and v.kind = 'identity'
  and v.result = 'passed' and v.revoked_at is null and coalesce(v.expires_at > now(), true))`;

export const membersOf = (trx: Trx, officeId: string) =>
  trx
    .selectFrom("organisationMember")
    .innerJoin("account", "account.id", "organisationMember.accountId")
    .where("organisationMember.organisationId", "=", officeId)
    .where("organisationMember.leftAt", "is", null)
    .select([
      "account.id",
      "account.displayName as name",
      "organisationMember.role",
      "organisationMember.mayList",
      "organisationMember.mayChat",
      "organisationMember.mayNumbers",
      "organisationMember.joinedAt",
    ])
    .orderBy("organisationMember.joinedAt")
    .orderBy("account.id");
