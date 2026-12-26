import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { startLocal } from "../src/local-postgres.ts";

test("a database that does not start says why", async () => {
  const folder = await mkdtemp(join(tmpdir(), "marketplace-start-"));
  await writeFile(join(folder, "PG_VERSION"), "18");
  await expect(startLocal(folder, 1, false)).rejects.toThrow(/did not start:\n.*postgresql\.conf/s);
  await rm(folder, { recursive: true, force: true });
});
