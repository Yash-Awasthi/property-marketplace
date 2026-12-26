/** Everything sent to an address that a partner or an office named, and the events among it. */
import { createHmac } from "node:crypto";
import { lookup, resolveTxt } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";
import { decrypt } from "./crypto.ts";
import { type Db, now, sql } from "./db.ts";
import { switches } from "./settings.ts";

/** The network as this module sees it. A test puts its own in. */
export const outside = {
  resolve: async (host: string) => (await lookup(host, { all: true })).map((found) => found.address),
  txt: (host: string) => resolveTxt(host),
  request,
};

const TIMEOUT = 5000;

const inside = new BlockList();
for (const [network, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  inside.addSubnet(network, bits, "ipv4");
// A cloud's own service on a public number.
inside.addAddress("168.63.129.16", "ipv4");
// Tunnels and documentation inside the public range of IPv6.
for (const [network, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const)
  inside.addSubnet(network, bits, "ipv6");
const worldwide = new BlockList();
worldwide.addSubnet("2000::", 3, "ipv6");

export function isPublic(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) return !inside.check(address, "ipv4");
  return kind === 6 && worldwide.check(address, "ipv6") && !inside.check(address, "ipv6");
}

/** An https address with a name, on the usual port and without a password, or null. */
export function outsideUrl(text: string): URL | null {
  const url = URL.canParse(text) ? new URL(text) : null;
  if (url?.protocol !== "https:" || url.port || url.username || url.password || url.hash) return null;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  return !isIP(host) && host.includes(".") && !host.endsWith(".") ? url : null;
}

interface Call {
  method: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  /** The largest answer that is read. */
  most: number;
  /** Takes the beginning of a larger answer instead of failing, where the status is what counts. */
  cut?: boolean;
}

/**
 * Asks an outside address. The name is resolved once, every answer must be a public address, and the
 * connection goes to the one that was checked. A redirect is an answer like any other and is not followed.
 */
export async function callOutside(address: string, call: Call): Promise<{ status: number; body: string }> {
  const url = outsideUrl(address);
  if (!url) throw new Error("not an address we may call");
  const signal = AbortSignal.timeout(TIMEOUT);
  const late = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(new Error("too slow")), { once: true });
  });
  const found = await Promise.race([outside.resolve(url.hostname), late]);
  if (!found.length || !found.every(isPublic)) throw new Error("not a public address");
  const answer = new Promise<{ status: number; body: string }>((resolve, reject) => {
    const sent = outside.request(
      {
        host: found[0],
        port: 443,
        // The certificate is checked against the name, not against the number we connect to.
        servername: url.hostname,
        path: url.pathname + url.search,
        method: call.method,
        headers: {
          ...call.headers,
          host: url.hostname,
          ...(call.body !== undefined && { "content-length": String(Buffer.byteLength(call.body)) }),
        },
        agent: false,
        signal,
      },
      (response) => {
        const parts: Buffer[] = [];
        let size = 0;
        const done = () =>
          resolve({
            status: response.statusCode ?? 0,
            body: Buffer.concat(parts).subarray(0, call.most).toString("utf8"),
          });
        response.on("data", (part: Buffer) => {
          size += part.length;
          if (size <= call.most || call.cut) parts.push(part);
          if (size <= call.most) return;
          if (call.cut) done();
          sent.destroy(new Error("answer too large"));
        });
        response.on("error", reject);
        response.on("end", done);
      },
    );
    sent.on("error", reject);
    sent.end(call.body);
  });
  return Promise.race([answer, late]);
}

/** So many letters of a partner key are kept readable, for its owner to know it by. */
export const PARTNER_KEY_SHOWN = 10;

/** Pauses in seconds after each failed try. Together they are longer than a day. */
export const PAUSES = [60, 300, 1800, 7200, 18_000, 36_000, 43_200];
export const EVENTS = ["lead.created", "listing.changed"] as const;
/** Older changes are not told any more. Shorter than the time a told event is kept. */
const DAYS_BACK = 7;
const BATCH = 50;
/** So many addresses are told at once. */
const AT_ONCE = 10;
/** After so many failures in a row an address waits an hour. */
const FAILURES = 20;

export const signature = (secret: string, time: string, body: string) =>
  createHmac("sha256", secret).update(`${time}.${body}`).digest("hex");

export function post(url: string, secret: string, id: string, body: string) {
  const time = String(Math.floor(Date.now() / 1000));
  return callOutside(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-partner-event": id,
      "x-partner-timestamp": time,
      "x-partner-signature": `v1=${signature(secret, time, body)}`,
    },
    body,
    most: 4096,
    cut: true,
  });
}

/** Finds what is new for each address. Events carry ids only; the rest is asked for with a key. */
async function collect(db: Db): Promise<void> {
  const since = sql`greatest(a.created_at, now() - make_interval(days => ${DAYS_BACK}))`;
  const open = sql`partner_address a join organisation g on g.id = a.organisation_id and g.closed_at is null`;
  await sql`
    insert into partner_event (address_id, kind, data)
    select a.id, 'lead.created',
      jsonb_build_object('leadId', c.id, 'listingId', o.id, 'reference', o.partner_reference)
    from ${open}
    join conversation c on c.organisation_id = a.organisation_id and c.created_at > ${since}
    join offer o on o.id = c.offer_id
    where a.ended_at is null and 'lead.created' = any(a.events) and not exists (
      select 1 from partner_event e
      where e.address_id = a.id and e.kind = 'lead.created' and e.data ->> 'leadId' = c.id::text)`.execute(db);
  await sql`
    insert into partner_event (address_id, kind, data)
    select a.id, 'listing.changed',
      jsonb_build_object('listingId', o.id, 'reference', o.partner_reference, 'status', o.status)
    from ${open}
    join offer o on o.organisation_id = a.organisation_id and o.updated_at > ${since}
    where a.ended_at is null and 'listing.changed' = any(a.events) and o.status::text is distinct from (
      select e.data ->> 'status' from partner_event e
      where e.address_id = a.id and e.kind = 'listing.changed' and e.data ->> 'listingId' = o.id::text
      order by e.created_at desc, e.id desc limit 1)`.execute(db);
}

/** Takes one due event of an address, so that another run does not send it at the same time. */
const claim = (db: Db, address: string) =>
  sql<{
    id: string;
    kind: string;
    data: unknown;
    createdAt: Date;
    tries: number;
    url: string;
    secret: Buffer;
  }>`
    update partner_event e set next_try_at = now() + interval '10 minutes'
    from partner_address a, organisation g
    where e.id = (
        select d.id from partner_event d
        join partner_address x on x.id = d.address_id and x.ended_at is null
        join organisation y on y.id = x.organisation_id and y.closed_at is null
        where x.id = ${address} and d.delivered_at is null and d.given_up_at is null and d.next_try_at <= now()
          and (x.waits_until is null or x.waits_until <= now())
        order by d.next_try_at, d.created_at, d.id limit 1 for update of d skip locked)
      and a.id = e.address_id and g.id = a.organisation_id
    returning e.id, e.kind, e.data, e.created_at, e.tries, a.url, a.secret_encrypted as secret`
    .execute(db)
    .then(({ rows }) => rows[0]);

/** Run by the clock. No transaction is open while an address is asked. */
export async function sendPartnerEvents(db: Db): Promise<void> {
  if (!switches.partners) return;
  await collect(db);
  const { rows } = await sql<{ id: string }>`
    select distinct a.id from partner_event e
    join partner_address a on a.id = e.address_id and a.ended_at is null
    where e.delivered_at is null and e.given_up_at is null and e.next_try_at <= now()`.execute(db);
  const waiting = rows.map((row) => row.id);
  // To one address one after the other. An event that is sent again can still come after a newer one.
  const lane = async () => {
    for (let address = waiting.pop(); address; address = waiting.pop()) await sendTo(db, address);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, lane));
}

/** Stops at the first failure, so that a silent server costs one wait and not one for each event. */
async function sendTo(db: Db, address: string): Promise<void> {
  for (let sent = 0; sent < BATCH; sent++) {
    const event = await claim(db, address);
    if (!event) return;
    const body = JSON.stringify({ id: event.id, type: event.kind, createdAt: event.createdAt, data: event.data });
    let failed: string | null;
    try {
      const { status } = await post(event.url, decrypt(event.secret), event.id, body);
      failed = status >= 200 && status < 300 ? null : `status ${status}`;
    } catch (error) {
      failed = (error instanceof Error ? error.message : "failed").slice(0, 200);
    }
    const pause = PAUSES[event.tries];
    await db
      .updateTable("partnerEvent")
      .set({
        tries: event.tries + 1,
        lastAnswer: failed,
        ...(!failed && { deliveredAt: now }),
        ...(failed && pause === undefined && { givenUpAt: now }),
        nextTryAt: failed && pause !== undefined ? sql<Date>`now() + make_interval(secs => ${pause})` : null,
      })
      .where("id", "=", event.id)
      .execute();
    await sql`update partner_address set failures = case when ${failed === null} then 0 else failures + 1 end,
      waits_until = case when ${failed !== null} and failures + 1 >= ${FAILURES} then now() + interval '1 hour' end
      where id = ${address}`.execute(db);
    if (failed) return;
  }
}
