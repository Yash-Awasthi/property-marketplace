import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startLocal } from "./local-postgres.ts";

/** Rewrites db-types.ts from the migrations, using a throwaway database. */
const folder = await mkdtemp(join(tmpdir(), "marketplace-types-"));
const { server, ownerUrl } = await startLocal(join(folder, "pg"), 55439, false);
const { status } = spawnSync(
  process.execPath,
  [
    fileURLToPath(new URL("../node_modules/kysely-codegen/dist/cli/bin.js", import.meta.url)),
    "--dialect=postgres",
    "--camel-case",
    `--url=${ownerUrl}`,
    `--out-file=${fileURLToPath(new URL("db-types.ts", import.meta.url))}`,
    "--numeric-parser=number",
    "--date-parser=string",
    '--type-mapping={"int8":"number"}',
    "--exclude-pattern=(schema_migration|pgboss.*)",
  ],
  { stdio: "inherit" },
);
await server.stop();
await rm(folder, { recursive: true, force: true });
process.exit(status ?? 1);
