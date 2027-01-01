import { existsSync } from "node:fs";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import { prepareJobs } from "./jobs.ts";
import { migrate } from "./migrate.ts";
import { seed } from "./seed.ts";

/** A real PostgreSQL for development and tests, without Docker. Never used in production. */
export async function startLocal(databaseDir: string, port: number, persistent: boolean) {
  let said = "";
  const hear = (text: unknown) => {
    said = `${said}${String(text)}\n`.slice(-2000);
  };
  const server = new EmbeddedPostgres({
    databaseDir,
    port,
    user: "owner",
    password: "dev-only",
    persistent,
    // With the plain C character type, spelling search ignores Hindi letters. The months of the logs begin in UTC, as on a server.
    initdbFlags: [
      "--encoding=UTF8",
      `--locale=${process.platform === "win32" ? "en-US.UTF-8" : "C.UTF-8"}`,
      "--set=timezone=UTC",
    ],
    // Its read helpers outlive a killed server on Windows and keep the port, so it reads by itself.
    // Tests run many copies of the programs at once.
    postgresFlags: ["-c", "io_method=sync", "-c", "max_connections=300"],
    onLog: hear,
    onError: hear,
  });
  try {
    if (!existsSync(join(databaseDir, "PG_VERSION"))) await server.initialise();
    await server.start();
  } catch (cause) {
    // The library gives no reason of its own.
    throw new Error(`PostgreSQL did not start:\n${said.trim()}`, { cause });
  }

  const url = (user: string, database = "marketplace") => `postgres://${user}:dev-only@localhost:${port}/${database}`;
  const admin = new pg.Client({ connectionString: url("owner", "postgres") });
  await admin.connect();
  const { rowCount } = await admin.query("select 1 from pg_database where datname = 'marketplace'");
  if (!rowCount) await admin.query("create database marketplace");
  await admin.end();

  const applied = await migrate(url("owner"));
  await prepareJobs(url("owner"));
  await seed(url("owner"), true);

  const owner = new pg.Client({ connectionString: url("owner") });
  await owner.connect();
  for (const [login, role] of [
    ["api", "marketplace_app"],
    ["worker", "marketplace_worker"],
  ] as const) {
    const { rowCount: exists } = await owner.query("select 1 from pg_roles where rolname = $1", [login]);
    if (!exists) await owner.query(`create role ${login} login password 'dev-only' in role ${role}`);
  }
  await owner.end();
  return { server, applied, ownerUrl: url("owner"), apiUrl: url("api"), workerUrl: url("worker") };
}
