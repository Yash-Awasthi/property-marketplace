import { type Db, sql } from "./db.ts";
import { env } from "./env.ts";
import { checkStoredCard, type StoredCard } from "./processing.ts";

const NAME = "stored-cards";

/**
 * Looks once through the identity cards that were stored before files were read. With `act` it
 * remembers how far it came, so it can be stopped at any time and started again.
 */
export async function checkStoredCards(db: Db, act: boolean): Promise<Record<StoredCard, number>> {
  if (env.READ_PICTURES !== "on") throw new Error("Set READ_PICTURES=on. Without it no number can be found.");
  const counts = { clean: 0, deleted: 0, covered: 0, held: 0, missing: 0, unreadable: 0 };
  const { rows } = await sql<{ marker: string | null }>`select marker from system_run where name = ${NAME}`.execute(db);
  for (let after = rows[0]?.marker ?? "00000000-0000-0000-0000-000000000000"; ; ) {
    const next = await db
      .selectFrom("document")
      .where("kind", "=", "identity")
      .where("state", "=", "ready")
      .where("id", ">", after)
      .orderBy("id")
      .select("id")
      .limit(1)
      .executeTakeFirst();
    if (!next) return counts;
    counts[await checkStoredCard(db, next.id, act)]++;
    after = next.id;
    if (act) {
      await sql`insert into system_run (name, marker) values (${NAME}, ${after})
        on conflict (name) do update set ran_at = now(), marker = excluded.marker`.execute(db);
    }
  }
}
