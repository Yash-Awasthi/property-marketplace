import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { cleanScan } from "../../src/scan-file.ts";

test("of a very large scan the million spots that are seen most are kept", { timeout: 60_000 }, async () => {
  const count = 1_000_010;
  const data = Buffer.alloc(count * 32);
  for (let i = 0; i < count; i++) {
    data.writeFloatLE(i, i * 32);
    // The first ten are the smallest.
    for (let n = 3; n < 6; n++) data.writeFloatLE(i < 10 ? 0.001 : 1, i * 32 + n * 4);
    data.set([0, 0, 0, 255, 255, 128, 128, 128], i * 32 + 24);
  }
  const folder = await mkdtemp(join(tmpdir(), "marketplace-scan-"));
  try {
    await writeFile(join(folder, "in"), data);
    // One spot stands too far out for a place, which leaves nothing wrong with the others.
    expect(await cleanScan(join(folder, "in"), join(folder, "out"))).toBeNull();
    const out = await readFile(join(folder, "out"));
    expect(out.length).toBeLessThanOrEqual(1_000_000 * 32);
    for (let i = 0; i < 1000; i++) expect(out.readFloatLE(i * 32)).toBeGreaterThanOrEqual(10);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
