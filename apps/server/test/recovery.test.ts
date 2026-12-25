import { randomUUID } from "node:crypto";
import { appendFile, cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import { expect, test } from "vitest";
import { recovered } from "../src/backup.ts";
import { migrate } from "../src/migrate.ts";

const freePort = () =>
  new Promise<number>((done) => {
    const probe = createServer().listen(0, () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => done(port));
    });
  });

const server = (databaseDir: string, port: number) =>
  new EmbeddedPostgres({
    databaseDir,
    port,
    user: "owner",
    password: "dev-only",
    persistent: true,
    initdbFlags: ["--encoding=UTF8", `--locale=${process.platform === "win32" ? "en-US.UTF-8" : "C.UTF-8"}`],
    postgresFlags: ["-c", "io_method=sync"],
    onLog: () => {},
    onError: () => {},
  });

async function connected(port: number, database = "marketplace") {
  const client = new pg.Client({ connectionString: `postgres://owner:dev-only@localhost:${port}/${database}` });
  await client.connect();
  return client;
}

/** The same mechanism as in production: a base copy, then every piece of the log, sent away as it fills. */
test("an empty server is brought back to a chosen minute from a base copy and the log", {
  timeout: 180_000,
}, async () => {
  const folder = (await mkdtemp(join(tmpdir(), "marketplace-recovery-"))).replaceAll("\\", "/");
  const [first, second, log, backups, files] = ["first", "second", "log", "backups", "files"].map(
    (name) => `${folder}/${name}`,
  ) as [string, string, string, string, string];
  await mkdir(log);
  const copier = `${folder}/copy.mjs`;
  await writeFile(copier, 'import { copyFileSync } from "node:fs";\ncopyFileSync(process.argv[2], process.argv[3]);\n');
  const port = await freePort();
  const restoredPort = await freePort();
  const primary = server(first, port);
  let restored: EmbeddedPostgres | undefined;
  try {
    await primary.initialise();
    await appendFile(
      `${first}/postgresql.auto.conf`,
      `archive_mode = on\narchive_command = 'node "${copier}" "%p" "${log}/%f"'\n`,
    );
    await primary.start();
    const admin = await connected(port, "postgres");
    await admin.query("create database marketplace");
    await migrate(`postgres://owner:dev-only@localhost:${port}/marketplace`);

    await admin.query("select pg_backup_start('base', true)");
    await cp(first, second, {
      recursive: true,
      filter: (path) => !/[\\/]pg_wal[\\/]/.test(path) && !basename(path).startsWith("postmaster."),
    });
    const { rows: stopped } = await admin.query("select labelfile from pg_backup_stop()");
    await writeFile(`${second}/backup_label`, stopped[0].labelfile);

    const work = await connected(port);
    const person = (name: string) =>
      work
        .query("insert into account (display_name, phone_hash) values ($1, $2) returning id", [name, Buffer.from(name)])
        .then(({ rows }) => rows[0].id);
    const kept = await person("Kept");
    const leaver = await person("Left later");
    await work.query(
      "insert into document (account_id, kind, storage_key, state) values ($1, 'title', 'private/deed', 'ready')",
      [kept],
    );
    await sleep(1500);
    const { rows: at } = await work.query("select now()::text as minute");
    await sleep(1500);
    await work.query("delete from document");
    await person("After the damage");
    const { rows: last } = await work.query("select pg_walfile_name(pg_switch_wal()) as piece");
    await expect
      .poll(
        async () => (await work.query("select last_archived_wal from pg_stat_archiver")).rows[0].last_archived_wal,
        {
          timeout: 30_000,
        },
      )
      .toBe(last[0].piece);
    await work.end();
    await admin.end();
    // The first server is lost here and is not looked at again.
    await primary.stop();

    await appendFile(
      `${second}/postgresql.auto.conf`,
      [
        "archive_mode = off",
        `restore_command = 'node "${copier}" "${log}/%f" "%p"'`,
        `recovery_target_time = '${at[0].minute}'`,
        "recovery_target_action = 'promote'",
        "",
      ].join("\n"),
    );
    await writeFile(`${second}/recovery.signal`, "");
    restored = server(second, restoredPort);
    await restored.start();
    const check = await connected(restoredPort);
    await expect
      .poll(async () => (await check.query("select pg_is_in_recovery() as busy")).rows[0].busy, { timeout: 30_000 })
      .toBe(false);
    const names = await check.query("select display_name from account order by display_name");
    expect(names.rows.map((row) => row.display_name)).toEqual(["Kept", "Left later"]);
    expect((await check.query("select 1 from document")).rowCount).toBe(1);
    await check.end();

    const ownerUrl = `postgres://owner:dev-only@localhost:${restoredPort}/marketplace`;
    await expect(recovered({ ownerUrl, dir: backups, filesDir: files })).rejects.toThrow("not a backup folder");
    await mkdir(`${backups}/runs`, { recursive: true });
    await mkdir(`${backups}/deleted`);
    await writeFile(`${backups}/deleted/${leaver}`, "");
    await writeFile(`${backups}/deleted/${randomUUID()}`, "");
    const found = await recovered({ ownerUrl, dir: backups, filesDir: files });
    expect(found).toMatchObject({ deletedAgain: 1, missing: ["private/deed"] });
    expect(found.replayed).toBeInstanceOf(Date);
    await mkdir(`${files}/private`, { recursive: true });
    await writeFile(`${files}/private/deed`, "x");
    expect((await recovered({ ownerUrl, dir: backups, filesDir: files })).missing).toEqual([]);
  } finally {
    await primary.stop().catch(() => {});
    await restored?.stop().catch(() => {});
    await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
