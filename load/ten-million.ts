// What growth past a million properties rests on, tried on one computer in a throwaway database:
//   node load/ten-million.ts copy             a real copy that follows the main database, and how far it is behind
//   node load/ten-million.ts messages [rows]  chats in one table beside chats split by month
// The full proof, ten million properties under the mixed load, needs a server of its own:
//   node load/million.ts <owner address> <file> 10   and then   node load/run.ts   as load/README.md says.
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { startLocal } from "../apps/server/src/local-postgres.ts";

const need = createRequire(new URL("../apps/server/package.json", import.meta.url));
const pg = need("pg");
const [what = "", size = "1000000"] = process.argv.slice(2);
const folder = await mkdtemp(join(tmpdir(), "marketplace-ten-"));

/** The middle and the slowest twentieth of many times, in milliseconds. */
async function times(count: number, work: (i: number) => Promise<unknown>) {
  const all: number[] = [];
  for (let i = 0; i < count; i++) {
    const from = performance.now();
    await work(i);
    all.push(performance.now() - from);
  }
  all.sort((a, b) => a - b);
  const at = (share: number) => all[Math.floor((count - 1) * share)]!.toFixed(2);
  return `50th ${at(0.5)} ms, 95th ${at(0.95)} ms`;
}

async function copy() {
  const main = await startLocal(join(folder, "main"), 55443, false);
  const client = new pg.Client({ connectionString: main.ownerUrl });
  await client.connect();
  // Started bare: a copy takes no migrations, it gets everything from the main database.
  const { default: EmbeddedPostgres } = await import(pathToFileURL(need.resolve("embedded-postgres")).href);
  const second = new EmbeddedPostgres({
    databaseDir: join(folder, "copy"),
    port: 55444,
    user: "owner",
    password: "dev-only",
    persistent: true,
    postgresFlags: ["-c", "io_method=sync", "-c", "max_connections=300"],
    onLog: () => {},
    onError: () => {},
  });
  try {
    await client.query("create table t (id int primary key, at timestamptz default clock_timestamp())");
    await client.query("alter system set wal_level = replica");
    await client.query("select pg_backup_start('copy', true)");
    await cp(join(folder, "main"), join(folder, "copy"), {
      recursive: true,
      filter: (path) => !path.endsWith("postmaster.pid"),
    });
    const { rows } = await client.query("select labelfile from pg_backup_stop(false)");
    await writeFile(join(folder, "copy", "backup_label"), rows[0].labelfile);
    await writeFile(join(folder, "copy", "standby.signal"), "");
    const address = new URL(main.ownerUrl);
    const from = `host=${address.hostname} port=${address.port} user=${address.username} password=${address.password}`;
    await writeFile(join(folder, "copy", "postgresql.auto.conf"), `primary_conninfo = '${from}'\n`);
    // It waits for the words of a database that takes changes, which a copy never says. So we knock.
    second.start().catch(() => {});
    const readerUrl = main.ownerUrl.replace(":55443", ":55444");
    let reader = new pg.Client({ connectionString: readerUrl });
    for (let tries = 0; ; tries++) {
      try {
        await reader.connect();
        break;
      } catch (error) {
        if (tries > 60) throw error;
        await new Promise((done) => setTimeout(done, 500));
        reader = new pg.Client({ connectionString: readerUrl });
      }
    }
    console.log("a copy that follows:", (await reader.query("select pg_is_in_recovery() as it")).rows[0].it);
    const line = await times(300, async (i) => {
      await client.query("insert into t values ($1)", [i]);
      while (!(await reader.query("select 1 from t where id = $1", [i])).rows.length);
    });
    console.log("until a change is on the copy:", line);
    await reader.query("insert into t values (-1)").catch((error: { code: string }) => {
      console.log("a change on the copy is refused with", error.code);
    });
    await reader.end();
  } finally {
    await second.stop();
    await client.end();
    await main.server.stop();
  }
}

async function messages(rows: number) {
  const { server, ownerUrl } = await startLocal(join(folder, "pg"), 55443, false);
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  const chats = Math.round(rows / 10);
  const columns = `chat uuid not null, sequence bigint not null, id uuid not null, sender uuid not null, body text not null,
    sent_at timestamptz not null`;
  try {
    await client.query(`create table chat as select n, md5(n::text)::uuid as id from generate_series(1, ${chats}) n`);
    await client.query(`create table whole (${columns}, primary key (chat, sequence), unique (id))`);
    await client.query(
      `create table split (${columns}, primary key (chat, sequence, sent_at), unique (id, sent_at)) partition by range (sent_at)`,
    );
    for (let month = 0; month < 24; month++) {
      await client.query(`create table split_${month} partition of split for values
        from (timestamptz '2025-01-01' + interval '${month} months') to (timestamptz '2025-01-01' + interval '${month + 1} months')`);
    }
    // A chat lasts a few weeks and begins anywhere in the two years.
    const fill = `select md5(((n % ${chats}) + 1)::text)::uuid, n / ${chats} + 1, gen_random_uuid(), gen_random_uuid(),
      repeat('A question about the flat. ', 3), timestamptz '2025-01-01' + make_interval(hours => (n % ${chats} ::bigint * 7919 % 16500)::int + (n / ${chats})::int * 40)
      from generate_series(0, ${rows - 1}) n`;
    for (const table of ["whole", "split"]) {
      const from = performance.now();
      await client.query(`insert into ${table} ${fill}`);
      await client.query(`vacuum analyze ${table}`);
      console.log(`${table}: ${rows} rows in ${Math.round((performance.now() - from) / 1000)} s`);
    }
    await client.query("checkpoint");
    const some = (i: number) => ((i * 7_654_321) % chats) + 1;
    for (const table of ["whole", "split", "whole", "split"]) {
      const read = await times(2000, (i) =>
        client.query({
          name: `read-${table}`,
          text: `select * from ${table} where chat = md5($1::text)::uuid order by sequence desc limit 50`,
          values: [String(some(i))],
        }),
      );
      const write = await times(1000, () =>
        client.query({
          name: `write-${table}`,
          text: `insert into ${table} values (md5($1::text)::uuid, 1000 + (random() * 1e12)::bigint, gen_random_uuid(), gen_random_uuid(), 'Yes', '2026-12-20')`,
          values: [String(some(Math.floor(Math.random() * chats)))],
        }),
      );
      console.log(`${table}: read a chat ${read}; send ${write}`);
    }
  } finally {
    await client.end();
    await server.stop();
  }
}

try {
  if (what === "copy") await copy();
  else if (what === "messages") await messages(Number(size));
  else throw new Error("say what: copy, or messages [rows]");
} finally {
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
