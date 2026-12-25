import { randomUUID } from "node:crypto";
import { join } from "node:path";
import pg from "pg";
import { afterAll } from "vitest";

/** Every test file works on a copy of the prepared database and in a folder of its own, so none sees the rows of another. */
const name = `test_${randomUUID().replaceAll("-", "")}`;
const run = async (command: string) => {
  const admin = new pg.Client({
    connectionString: `postgres://owner:dev-only@localhost:${process.env.TEST_DB_PORT}/postgres`,
  });
  await admin.connect();
  try {
    await admin.query(command);
  } finally {
    await admin.end();
  }
};

await run(`create database ${name} template marketplace`);
process.env.TEST_DATABASE = name;
for (const setting of ["DATABASE_URL", "WORKER_DATABASE_URL"]) {
  process.env[setting] = process.env[setting]!.replace(/[^/]+$/, name);
}
process.env.FILES_DIR = join(process.env.FILES_DIR!, name);

// A file that left a connection open keeps its copy until the whole run ends.
afterAll(() => run(`drop database if exists ${name}`).catch(() => {}));
