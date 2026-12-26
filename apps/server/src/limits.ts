import type { FastifyRequest } from "fastify";
import { asSystem, bySystem } from "./acting.ts";
import { type Db, sql } from "./db.ts";
import { env } from "./env.ts";
import { AppError } from "./errors.ts";
import { mapsPerMonth, settings, smsPerDay } from "./settings.ts";

/** Counts a try and says how many there are. The count is kept even if the request then fails. */
export const count = (db: Db, bucket: string, seconds: number, by = 1) =>
  asSystem(() =>
    db
      .insertInto("rateLimit")
      .values({ bucket, hits: by, resetsAt: sql`now() + make_interval(secs => ${seconds})` })
      .onConflict((conflict) =>
        conflict.column("bucket").doUpdateSet({
          hits: sql`case when rate_limit.resets_at < now() then excluded.hits else rate_limit.hits + excluded.hits end`,
          resetsAt: sql`case when rate_limit.resets_at < now() then excluded.resets_at else rate_limit.resets_at end`,
        }),
      )
      .returning(["hits", sql<number>`ceil(extract(epoch from resets_at - now()))::int`.as("wait")])
      .executeTakeFirstOrThrow(),
  );

export async function limit(db: Db, bucket: string, most: number, seconds: number): Promise<void> {
  const { hits, wait } = await count(db, bucket, seconds);
  if (hits > most) throw new AppError("TOO_MANY", { extra: { retryAfter: wait } });
}

const INDIA = 5.5 * 3_600_000;
export const today = () => new Date(Date.now() + INDIA).toISOString().slice(0, 10);
export const untilMidnight = () => Math.ceil(86_400 - (((Date.now() + INDIA) / 1000) % 86_400));

/** Who counts as one address: four groups of IPv6 are one home, and an IPv4 address inside IPv6 is itself. */
export function addressOf({ ip }: { ip: string }): string {
  const inside = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (inside) return inside[1]!;
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.split("::");
  const left = head.split(":").filter(Boolean);
  const right = tail?.split(":").filter(Boolean) ?? [];
  return [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right].slice(0, 4).join(":");
}

/** Codes and notices have totals of their own, so that notices never close the sign-in. */
const smsBucket = (kind: "code" | "notice") => `sms:${kind}:${today()}`;
const smsMost = { code: settings.sms.codesPerDay, notice: smsPerDay };

/** One row for each day in India. metrics.ts reads it too, and tells the person on call. */
export async function countSms(db: Db, kind: "code" | "notice"): Promise<boolean> {
  return (await count(db, smsBucket(kind), 2 * 86_400)).hits <= smsMost[kind];
}

/** More than half of the codes of today are gone, and some are left. */
export async function codesRunLow(db: Db): Promise<boolean> {
  const { hits } = await count(db, smsBucket("code"), 2 * 86_400, 0);
  return hits > smsMost.code / 2 && hits < smsMost.code;
}

/** One row for each month in India. One address alone cannot use up the budget. */
export async function countMap(db: Db, address: string): Promise<boolean> {
  if ((await count(db, `map-of:${address}`, 86_400)).hits > Math.max(100, mapsPerMonth / 50)) return false;
  return (await count(db, `map:${today().slice(0, 7)}`, 40 * 86_400)).hits <= mapsPerMonth;
}

/** Reads in one minute. Without sign-in an address counts, and a mobile network has thousands of people behind one. */
const GROUPS = {
  search: { person: 60, address: 3000 },
  map: { person: 60, address: 3000 },
  page: { person: 90, address: 3000 },
  typing: { person: 120, address: 5000 },
  list: { person: 10, address: 100 },
};
export type LimitGroup = keyof typeof GROUPS;

declare module "fastify" {
  interface FastifyContextConfig {
    /** For new public reads. The older ones are in the table of limits.ts. */
    reads?: LimitGroup;
  }
}

const TABLE: Record<string, LimitGroup> = {
  "/search": "search",
  "/projects": "search",
  "/home": "page",
  "/search/map": "map",
  "/properties": "page",
  "/properties/:id": "page",
  "/properties/:id/sellers": "page",
  "/properties/:id/distances": "page",
  "/properties/:id/similar": "page",
  "/properties/:id/history": "page",
  "/properties/:id/land-record": "page",
  "/sellers/:id": "page",
  "/estimate": "page",
  "/prices": "page",
  "/localities/:id": "page",
  "/localities/:id/prices": "page",
  "/localities": "typing",
  "/professionals": "page",
  "/trust-report": "page",
  "/sitemap": "list",
  "/sitemap/:group": "page",
};

const WINDOW = 60_000;
interface Count {
  waiting: number;
  known: number;
  ends: number;
}
const counts = new Map<string, Count>();
const MANY = 5000;
const MOST = 50_000;
let cleanedAt = 0;

/** Looks through all of them at most once a second. A count that is dropped early goes on from the database. */
function clean() {
  if (counts.size > MANY && Date.now() - cleanedAt >= 1000) {
    cleanedAt = Date.now();
    for (const [old, { ends }] of counts) if (ends < cleanedAt) counts.delete(old);
  }
  if (counts.size >= MOST) counts.delete(counts.keys().next().value!);
}

/**
 * Counts here first and tells the database now and then, so a limit holds for all
 * servers together without a write for each page. Each minute has its own row.
 */
const countRead = bySystem(addRead);
async function addRead(db: Db, name: string, most: number) {
  const slot = Math.floor(Date.now() / WINDOW);
  const key = `${name}:${slot}`;
  let count = counts.get(key);
  if (!count) {
    clean();
    count = { waiting: 0, known: 0, ends: (slot + 1) * WINDOW };
    counts.set(key, count);
  }
  count.waiting++;
  let full = count.known + count.waiting > most;
  if (!full && (count.known === 0 || count.waiting >= most / 20)) {
    const hits = count.waiting;
    count.known += hits;
    count.waiting = 0;
    const saved = await db
      .insertInto("rateLimit")
      .values({ bucket: key, hits, resetsAt: new Date(count.ends) })
      .onConflict((conflict) => conflict.column("bucket").doUpdateSet({ hits: sql`rate_limit.hits + ${hits}` }))
      .returning("hits")
      .executeTakeFirstOrThrow();
    count.known = Math.max(count.known, saved.hits);
    // By now later requests are counted too. They judge themselves.
    full = saved.hits > most;
  }
  if (full) throw new AppError("TOO_MANY", { extra: { retryAfter: Math.ceil((count.ends - Date.now()) / 1000) } });
}

/** Without a proxy every visitor of a development copy has the same address. */
const oneAddress = (ip: string) => env.NODE_ENV === "development" && /^(::1|(::ffff:)?127\.)/.test(ip);

/** Stops copying of the public pages. A signed-in person is counted by account only. */
export async function limitReads(db: Db, request: FastifyRequest): Promise<void> {
  if (request.method !== "GET" && request.method !== "HEAD") return;
  const { url, config } = request.routeOptions;
  const group = config.reads ?? TABLE[url?.replace(/^\/v1/, "") ?? ""];
  if (!group || oneAddress(request.ip)) return;
  const { person } = request;
  if (person) return countRead(db, `read:${group}:${person.id}`, GROUPS[group].person);
  await countRead(db, `read:${group}:${addressOf(request)}`, GROUPS[group].address);
}
