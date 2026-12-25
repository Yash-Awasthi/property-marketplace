/** Who may act for whom in an office. The row rules of migration 026 hold the same. */
import { bySystem } from "./acting.ts";
import { sql, type Trx } from "./db.ts";
import { switches } from "./settings.ts";

export type Right = "list" | "chat" | "numbers";

/** Rows of this seller, and those of the office where this person has the right. */
export const sellsAs = (table: "offer" | "conversation", personId: string, right: Right) => {
  const own = sql`${sql.ref(`${table}.sellerId`)} = ${personId}`;
  if (!switches.organisations) return sql<boolean>`${own}`;
  return sql<boolean>`(${own} or ${sql.ref(`${table}.organisationId`)} = (select office_for(${right})))`;
};

/** Joins the check `v` to the offer `o` it says something about: the seller's own, or that of their office. */
export const speaksFor = sql<boolean>`((v.account_id = o.seller_id and v.organisation_id is null) or v.organisation_id = o.organisation_id)`;

/** The office in which this person has the right, or null. */
export async function officeFor(trx: Trx, right: Right): Promise<string | null> {
  if (!switches.organisations) return null;
  const { rows } = await sql<{ id: string | null }>`select office_for(${right}) as id`.execute(trx);
  return rows[0]!.id;
}

/** Everybody on the seller's side of a chat who may read it, the responsible seller first. */
export const sellerSide = bySystem(
  async (trx: Trx, chat: { sellerId: string; organisationId: string | null }): Promise<string[]> => {
    if (!switches.organisations || !chat.organisationId) return [chat.sellerId];
    const rows = await trx
      .selectFrom("organisationMember")
      .where("organisationId", "=", chat.organisationId)
      .where("leftAt", "is", null)
      .where("accountId", "!=", chat.sellerId)
      .where((eb) => eb.or([eb("mayChat", "=", true), eb("role", "in", ["owner", "manager"])]))
      .select("accountId")
      .execute();
    return [chat.sellerId, ...rows.map((row) => row.accountId)];
  },
);

/** Whether this person works in an office now. */
export const worksInOffice = bySystem(async (trx: Trx, accountId: string): Promise<boolean> => {
  const row = await trx
    .selectFrom("organisationMember")
    .where("accountId", "=", accountId)
    .where("leftAt", "is", null)
    .select("organisationId")
    .executeTakeFirst();
  return row !== undefined;
});

/** The office that this person leads, or null. */
export const leads = bySystem(async (trx: Trx, accountId: string): Promise<string | null> => {
  if (!switches.organisations) return null;
  const row = await trx
    .selectFrom("organisationMember")
    .where("accountId", "=", accountId)
    .where("leftAt", "is", null)
    .where("role", "in", ["owner", "manager"])
    .select("organisationId")
    .executeTakeFirst();
  return row?.organisationId ?? null;
});
