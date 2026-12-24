import { type Db, now, sql } from "../db.ts";
import { notify } from "../notify.ts";
import { settings } from "../settings.ts";

/** Warns administrators before an order or an incident report is due. Each deadline warns once. */
export async function raiseDuties(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const share = settings.complaint.escalateAt;
    const orders = await trx
      .updateTable("legalOrder")
      .set({ escalatedAt: now })
      .where("decidedAt", "is", null)
      .where("escalatedAt", "is", null)
      .where(now, ">=", sql<Date>`received_at + (due_at - received_at) * ${share}::float`)
      .returning("id")
      .execute();
    const due = orders.map(({ id }) => `order:${id}`);
    for (const [name, end, done] of [
      ["cert_in", "cert_in_due", "cert_in_told_at"],
      ["board", "board_due", "board_report_at"],
    ] as const) {
      const { rows } = await sql<{ id: string }>`
        update data_incident set escalated_for = escalated_for || ${name}::text
        where closed_at is null and ${sql.ref(done)} is null and not ${name} = any(escalated_for)
          and (personal_data or ${name} = 'cert_in')
          and now() >= noticed_at + (${sql.ref(end)} - noticed_at) * ${share}::float
        returning id`.execute(trx);
      due.push(...rows.map(({ id }) => `${name}:${id}`));
    }
    if (!due.length) return;
    const admins = await trx.selectFrom("accountRole").where("role", "=", "admin").select("accountId").execute();
    for (const key of due) {
      for (const { accountId } of admins) {
        const staff = key.startsWith("order:") ? "orders" : "incidents";
        await notify(trx, accountId, "security", "duty_near", key, { staff });
      }
    }
  });
}
