import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { storedSecrets } from "../src/env.ts";
import { handles } from "../src/worker.ts";

const release = join(import.meta.dirname, "../../../deploy/release.sh").replaceAll("\\", "/");
/** The plain name finds another program on Windows. */
const bash = process.platform === "win32" ? "C:/Program Files/Git/bin/bash.exe" : "bash";

test("secrets are read from the folder that systemd names", async () => {
  const folder = await mkdtemp(join(tmpdir(), "secrets-"));
  expect(storedSecrets(undefined)).toEqual({});
  expect(storedSecrets(folder)).toEqual({});
  await writeFile(join(folder, "marketplace.secrets"), "# keys\nHASH_KEY=abc\nSMTP_URL=smtps://a:b=c@mail\n");
  expect(storedSecrets(folder)).toEqual({ HASH_KEY: "abc", SMTP_URL: "smtps://a:b=c@mail" });
  await rm(folder, { recursive: true });
});

test("the two kinds of worker share the queues and leave none out", () => {
  const queues = [
    "media.process",
    "video.process",
    "photo.read",
    "document.process",
    "message.notify",
    "edge.purge",
    "files.settle",
  ] as const;
  for (const queue of queues) {
    expect(handles("all", queue)).toBe(true);
    expect(handles("media", queue)).not.toBe(handles("send", queue));
  }
  expect(queues.filter((queue) => handles("send", queue))).toEqual(["message.notify", "edge.purge", "files.settle"]);
});

test.each([
  ["alter table offer add column note text;", true],
  ["alter table offer add column seen int not null default 0;", true],
  ["create table note (id uuid primary key, body text not null);", true],
  ["create index on offer (price) where price is not null;", true],
  ["alter type offer_state add value 'held';", true],
  ["-- we drop nothing\nalter table note add column x int;", true],
  ["alter table offer drop column price;", false],
  ["drop index offer_price;", false],
  ["alter table offer rename column price to amount;", false],
  ["alter table offer\n  alter column price type numeric;", false],
  ["alter table offer alter column price set not null;", false],
  ["alter table offer add column note text not null;", false],
  ["alter table offer add column a int not null, add column b int default 0;", false],
])("a release lets %j through: %s", async (text, passes) => {
  const folder = await mkdtemp(join(tmpdir(), "change-"));
  await writeFile(join(folder, "020_change.sql"), text);
  const run = () => execFileSync(bash, [release, "only-adds", "020_change.sql"], { cwd: folder, stdio: "pipe" });
  if (passes) expect(run).not.toThrow();
  else expect(run).toThrow(/does not only add/);
  await rm(folder, { recursive: true });
});
