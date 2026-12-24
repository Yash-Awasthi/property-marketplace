import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const FOLDER = new URL("../../../database/", import.meta.url);

/** Applies new SQL files in order, all or up to one name. An already applied file must never change. */
export async function migrate(connectionString: string, last?: string): Promise<string[]> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query("select pg_advisory_lock(492001)");
    await client.query(
      "create table if not exists schema_migration (name text primary key, checksum text not null, applied_at timestamptz not null default now())",
    );
    const { rows } = await client.query<{ name: string; checksum: string }>(
      "select name, checksum from schema_migration",
    );
    const applied = new Map(rows.map((row) => [row.name, row.checksum]));
    const done: string[] = [];
    for (const name of (await readdir(FOLDER)).filter((file) => /^\d{3}_.*\.sql$/.test(file)).sort()) {
      if (last && name > last) break;
      const text = (await readFile(new URL(name, FOLDER), "utf8")).replaceAll("\r\n", "\n");
      const checksum = createHash("sha256").update(text).digest("hex");
      if (applied.has(name)) {
        if (applied.get(name) !== checksum) throw new Error(`${name} changed after it was applied`);
        continue;
      }
      try {
        await client.query("begin");
        await client.query(text);
        await client.query("insert into schema_migration (name, checksum) values ($1, $2)", [name, checksum]);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw new Error(`${name} failed: ${(error as Error).message}`, { cause: error });
      }
      done.push(name);
    }
    return done;
  } finally {
    await client.end();
  }
}
