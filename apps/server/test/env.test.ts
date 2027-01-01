import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { expect, test } from "vitest";
import { problemsIn, readSettings } from "../src/env.ts";

const example = parseEnv(readFileSync(join(import.meta.dirname, "../../../deploy/site.env.example"), "utf8"));
/** The example as it is, with only the secrets filled in. */
const filled = {
  ...example,
  HASH_KEY: "a".repeat(64),
  DATA_KEY: "b".repeat(64),
  BACKUP_PUBLIC_KEY: "x",
  METRICS_TOKEN: "m".repeat(24),
  TURN_SECRET: "t".repeat(16),
  MAP_KEY: "k",
  REFRESH_SECRET: "r".repeat(24),
  EDGE_PURGE_SECRET: "e".repeat(24),
  STORE_PUBLIC_KEY_ID: "1",
  STORE_PUBLIC_SECRET: "a",
  STORE_PRIVATE_KEY_ID: "2",
  STORE_PRIVATE_SECRET: "b",
};
const complaints = (source: Record<string, string | undefined>): string[] => {
  try {
    readSettings(source);
  } catch (error) {
    return (error as Error).message
      .split("\n")
      .slice(1)
      .map((line) => line.split(":")[0]!);
  }
  return [];
};

test("the example file starts once its secrets are filled in", () => {
  expect(complaints(filled)).toEqual([]);
});

test("the example file as it is names every secret still missing", () => {
  expect(complaints(example)).toEqual([
    "HASH_KEY",
    "DATA_KEY",
    "BACKUP_DIR and BACKUP_PUBLIC_KEY",
    "METRICS_TOKEN",
    "MAP_KEY",
    "TURN_SECRET",
    "REFRESH_SECRET",
    "STORE_PUBLIC_KEY_ID, STORE_PUBLIC_SECRET, STORE_PRIVATE_KEY_ID, STORE_PRIVATE_SECRET",
    "EDGE_PURGE_URL and EDGE_PURGE_SECRET",
  ]);
});

test.each<[string, string, string]>([
  ["NODE_ENV", "", "NODE_ENV"],
  ["NODE_ENV", "live", "NODE_ENV"],
  ["PROXY_HOPS", "0", "PROXY_HOPS"],
  ["PROXY_HOPS", "", "PROXY_HOPS"],
  ["PUSH_PUBLIC_KEY", "x", "PUSH_PUBLIC_KEY and PUSH_PRIVATE_KEY"],
  ["PUSH_PRIVATE_KEY", "x", "PUSH_PUBLIC_KEY and PUSH_PRIVATE_KEY"],
  ["DEV_INBOX", "on", "DEV_INBOX"],
  ["BACKUP_DIR", "", "BACKUP_DIR and BACKUP_PUBLIC_KEY"],
  ["BACKUP_DIR", "/var/lib/marketplace/files/backup", "BACKUP_DIR"],
  ["BACKUP_DIR", "/var/lib/marketplace", "BACKUP_DIR"],
  ["METRICS_TOKEN", "short", "METRICS_TOKEN"],
  ["MAP_SUPPLIER", "", "MAP_SUPPLIER"],
  ["MAP_SUPPLIER", "other", "MAP_SUPPLIER"],
  ["MAP_KEY", "", "MAP_KEY"],
  ["TURN_SECRET", "", "TURN_SECRET"],
  ["SITE_URL", "http://example.in", "SITE_URL"],
])("%s set to '%s' is named once", (name, value, complaint) => {
  expect(complaints({ ...filled, [name]: value })).toEqual([complaint]);
});

test("production names everything it cannot start without", () => {
  const without = {
    SITE_NAME: "",
    GRIEVANCE_OFFICER: "",
    REFRESH_SECRET: "",
    TURN_URLS: "",
    DELETE_FROM: "",
    STORE_PRIVATE_SECRET: "",
    EDGE_PURGE_URL: "",
    MAP_SUPPLIER: "",
  };
  expect(complaints({ ...filled, ...without }).sort()).toEqual(
    Object.keys(without)
      .map((name) => (name === "EDGE_PURGE_URL" ? "EDGE_PURGE_URL and EDGE_PURGE_SECRET" : name))
      .sort(),
  );
  expect(complaints({ ...filled, TURN_URLS: "", SWITCHES: "calls=off" })).toEqual([]);
  expect(complaints({ ...filled, DELETE_FROM: "none" })).toEqual([]);
});

test("a backup on the same disk as the files is refused", () => {
  const here = import.meta.dirname;
  const settings = readSettings(filled);
  expect(problemsIn({ ...settings, FILES_DIR: join(here, "media"), BACKUP_DIR: join(here, "../src") })).toEqual([
    "BACKUP_DIR: another disk than FILES_DIR",
  ]);
});

test("a malformed value does not hide the other problems", () => {
  expect(complaints({ ...filled, PROXY_HOPS: "many", CLAMAV: "", LOG_DIR: "" })).toEqual([
    "PROXY_HOPS",
    "CLAMAV",
    "LOG_DIR",
  ]);
});

test("a development copy needs nothing but NODE_ENV, and empty values count as not set", () => {
  const settings = readSettings({ NODE_ENV: "development", METRICS_TOKEN: "", TURN_SECRET: "", PORT: "" });
  expect(settings).toMatchObject({ PORT: 4320, DEV_INBOX: "off" });
  expect(settings.METRICS_TOKEN).toBeUndefined();
});

test("development defaults are refused in production", () => {
  expect(complaints({ NODE_ENV: "production" })).toEqual(
    expect.arrayContaining(["SMS_PROVIDER", "EMAIL_PROVIDER", "DATA_KEY", "DATABASE_URL", "CLAMAV", "SITE_URL"]),
  );
});
