/** What a broken or hostile program may send. The server refuses it or keeps it as plain text, and never fails. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { settings } from "../../src/settings.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";
import { type Attack, attacksOn } from "./attacks.ts";
import { type Asker, type Headers, makeWorld, requests, send, type World } from "./world.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let w: World;
let admin: Client;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  w = await makeWorld(t, make);
  admin = await make.staffMember("admin");
}, 180_000);
afterAll(async () => {
  await make.stop();
  await t.stop();
});

let sent = 0;
/** The name of the request with the answer, if the server failed. The limits start again, so that none answers first. */
async function failure(who: Asker, method: string, path: string, body?: unknown, headers?: Headers) {
  if (sent++ % 20 === 0) await t.owner.query("delete from rate_limit");
  const reply = await send(who, method, path, body, headers);
  return reply.status >= 500 && reply.body?.code !== "TRY_LATER"
    ? [`${method} ${path.slice(0, 90)}: ${reply.status}`]
    : [];
}

const IDS = [
  "0",
  "-1",
  "1e400",
  "9".repeat(40),
  "undefined",
  "constructor",
  "%00",
  "%ff",
  "a%00b",
  "..%2f..%2f..%2fetc%2fpasswd",
  "'%20or%20'1'%3D'1",
  "%F0%9F%8F%A0",
  "x".repeat(4000),
];

test("an odd id in an address is refused by every request", { timeout: 180_000 }, async () => {
  const named = requests().filter(({ path }) => path.includes("{"));
  const failed: string[] = [];
  for (const { method, path } of named) {
    for (const id of IDS) {
      const body = method === "GET" || method === "DELETE" ? undefined : {};
      failed.push(...(await failure(admin, method, path.replaceAll(/\{\w+\}/g, id), body)));
    }
  }
  expect(failed).toEqual([]);
});

const ODD_BODIES: [string, unknown][] = [
  ["a list", []],
  ["a number", 1],
  ["a text", '"text"'],
  ["nothing", "null"],
  ["a prototype", '{"__proto__":{"roles":["admin"]},"constructor":{"prototype":{"x":1}}}'],
  ["half of an object", '{"name":'],
  ["very deep lists", "[".repeat(20_000) + "]".repeat(20_000)],
];

test.each(ODD_BODIES)(
  "%s instead of the fields is refused by every request",
  { timeout: 120_000 },
  async (_name, body) => {
    const failed: string[] = [];
    for (const { method, path } of requests().filter((one) => one.method !== "GET" && one.method !== "DELETE")) {
      const real = path.replaceAll(/\{(number|line|page)\}/g, "1").replaceAll(/\{\w+\}/g, randomUUID());
      failed.push(...(await failure(admin, method, real, body, { "content-type": "application/json" })));
    }
    expect(failed).toEqual([]);
    // Nothing of it reached what all objects share.
    expect(({} as { roles?: unknown }).roles).toBeUndefined();
  },
);

const ODD_WORDS: [string, string][] = [
  ["a null character", "a\u0000b"],
  ["half of a character pair", "home \ud83c here"],
  ["text that ends a statement", "'); drop table account; --"],
  ["markup", '<img src=x onerror="alert(1)"><script>alert(1)</script>'],
  ["control characters and turned text", "\u0007\u001b[31m \u202egnp.exe\u202c \u200b"],
  ["very long text", "क".repeat(60_000)],
  ["a path", "../../../../etc/passwd"],
];

/** The body once for each text in it, with that text replaced. */
function* withOdd(body: unknown, odd: string): Generator<unknown> {
  if (typeof body === "string") yield odd;
  else if (Array.isArray(body)) {
    for (const [at, value] of body.entries()) for (const other of withOdd(value, odd)) yield body.with(at, other);
  } else if (body && typeof body === "object" && !Buffer.isBuffer(body)) {
    for (const [name, value] of Object.entries(body)) {
      for (const other of withOdd(value, odd)) yield { ...body, [name]: other };
    }
  }
}

/** Requests that make something new, beside those that name a record. */
const NEW = async (): Promise<Record<string, Attack>> => ({
  "PATCH /me": { path: "/me", body: { name: "Asha", language: "en" } },
  "PUT /me/nominee": { path: "/me/nominee", body: { name: "Asha", contact: "asha@example.com", relation: "Sister" } },
  "POST /auth/codes": { path: "/auth/codes", body: { contact: "+919800000001" } },
  "POST /feedback": { path: "/feedback", body: { kind: "idea", body: "Larger letters please", page: "/en" } },
  "POST /page-faults": { path: "/page-faults", body: { message: "It broke", page: "/en", stack: "at x" } },
  "POST /complaints": {
    path: "/complaints",
    body: { category: "fake_listing", subjectType: "offer", subjectId: w.own.offerId, description: "Not a real house" },
  },
  "POST /me/care": {
    path: "/me/care",
    body: { kind: "write", topic: "other", subject: "A question", body: "How does it work?" },
  },
  "POST /me/searches": { path: "/me/searches", body: { name: "Near work", filters: { q: "garden", bedrooms: "3" } } },
  "POST /me/data-requests": {
    path: "/me/data-requests",
    body: { kind: "correct", field: "name", value: "Asha", text: "It is wrong" },
  },
  "POST /office/keys": { path: "/office/keys", body: { name: "Program", rights: ["leads.read"], days: 3 } },
  "PATCH /office": { path: "/office", body: { name: "Victim Homes" } },
  "PUT /me/business": {
    path: "/me/business",
    body: {
      name: "Movers",
      category: "movers",
      about: "We move homes inside the city.",
      website: "https://a.example.com",
    },
  },
  "POST /imports": { path: "/imports", body: { fileName: "list.csv", file: "intent,type\r\nsale,home" } },
  "POST /offers": {
    path: "/offers",
    body: {
      publicPlace: settings.publicPlaceText,
      intent: "sale",
      sellerRole: "owner",
      property: await make.home(),
      terms: make.SALE,
    },
  },
  "POST /properties/match": { path: "/properties/match", body: await make.home() },
  "POST /me/push-subscriptions": {
    path: "/me/push-subscriptions",
    body: { endpoint: "https://push.example.com/a", keys: { p256dh: "a", auth: "b" } },
  },
  "PUT /localities/{id}/reviews/mine": {
    path: `/localities/${(await make.place()).id}/reviews/mine`,
    body: { body: "Quiet lanes and good water.", lives: "now", water: 4 },
  },
});

test.each(ODD_WORDS)("%s in any field never makes the server fail", { timeout: 180_000 }, async (_name, odd) => {
  const failed: string[] = [];
  const attacks = attacksOn(t, make, w);
  // Those that end what the others need are left out, and those whose code has gone.
  const last = Object.keys(attacks).indexOf("POST /me/contacts/changes/{id}");
  const list: Record<string, Attack> = await NEW();
  for (const name of Object.keys(attacks).slice(0, last)) {
    if (!name.startsWith("GET") && !name.startsWith("DELETE")) list[name] = await attacks[name]!(w.mine.seller);
  }
  for (const [name, { path, body, headers, by = "seller" }] of Object.entries(list)) {
    for (const other of withOdd(body, odd)) {
      failed.push(...(await failure(w[by], name.split(" ")[0]!, path, other, headers)));
    }
  }
  expect(failed).toEqual([]);
});

test("fields where the bytes of a file belong are refused", async () => {
  await w.seller.post(`/imports/${w.brought}/archive`, { bytes: 40 });
  for (const [method, path] of [
    ["PUT", `/me/business/adverts/${w.advert}/video`],
    ["PATCH", `/uploads/document/${w.open}`],
    ["PATCH", `/uploads/import/${w.brought}`],
  ] as const) {
    const reply = await send(w.seller, method, path, { bytes: 1 }, { "upload-offset": "0" });
    expect(reply, path).toMatchObject({ status: 422, body: { code: "FILE_REFUSED" } });
  }
});

test("a null character is refused with the name of its field, and half an emoji is repaired", async () => {
  const refused = await w.buyer.patch("/me", { name: "Asha\u0000" });
  expect(refused).toMatchObject({ status: 400, body: { code: "BAD_REQUEST", problems: { name: { code: "wrong" } } } });
  const deep = await w.buyer.post("/me/searches", { name: "Mine", filters: { q: "a\u0000b" } });
  expect(deep.body.problems).toEqual({ "filters.q": { code: "wrong" } });
  const { body } = await w.buyer.post("/me/searches", { name: "By the lake \ud83c", filters: { bedrooms: "3" } });
  const kept = (await w.buyer.get("/me/searches")).body.items.find((one: { id: string }) => one.id === body.id);
  expect(kept.name).toBe("By the lake \ufffd");
});

test("odd text in a search is only looked for", { timeout: 120_000 }, async () => {
  const visitor = t.client();
  const failed: string[] = [];
  const pages = [
    "/search",
    "/search/facets",
    "/search/map",
    "/search/words",
    "/properties",
    "/projects",
    "/localities",
  ];
  for (const [, odd] of ODD_WORDS) {
    for (const path of pages) {
      for (const name of ["q", "locality", "bedrooms", "sort", "after", "priceMax", "bounds", "type", "limit"]) {
        // An address has no half pairs, and a proxy stops the very long ones.
        const value = encodeURIComponent(odd.toWellFormed().slice(0, 2000));
        failed.push(...(await failure(visitor, "GET", `${path}?${name}=${value}`)));
        failed.push(...(await failure(visitor, "GET", `${path}?${name}=1&${name}=${value}`)));
      }
    }
  }
  expect(failed).toEqual([]);
});
