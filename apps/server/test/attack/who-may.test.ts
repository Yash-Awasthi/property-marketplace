/** Sends every request of the interface as each kind of person and compares the answer with what docs/engineering/api.md promises. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { buildApp } from "../../src/app.ts";
import { env } from "../../src/env.ts";
import { SESSION_COOKIE } from "../../src/http.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";
import { type Asker, requests, send } from "./world.ts";

let t: Test;
let make: ReturnType<typeof maker>;
const people = {} as Record<string, Client>;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  for (const role of ["reviewer", "support", "admin"] as const) people[role] = await make.staffMember(role);
  people.member = await t.signIn("Member");
}, 120_000);
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const ALL = requests();
const STAFF = ALL.filter(({ path }) => path.startsWith("/staff/"));
const SIGNED_IN = ALL.filter(({ who }) => who.startsWith("Signed in"));

/** Something that fits each name in a path and belongs to nobody. */
const filled = (path: string) =>
  path.replaceAll(/\{(\w+)\}/g, (_all, name: string) => {
    if (name === "table") return "document";
    if (name === "list") return "unit-types";
    if (name === "action") return "cancel";
    if (name === "code") return "CG";
    // The one work list that all staff share.
    if (name === "name") return "complaints";
    return ["number", "line", "page"].includes(name) ? "999999" : randomUUID();
  });

/** The answers that are not as they should be. The limits for reading start again, so that they never answer first. */
async function wrong(
  list: typeof ALL,
  who: Asker,
  right: (reply: { status: number; code: string }, request: (typeof ALL)[number]) => boolean,
  headers?: Record<string, string>,
) {
  const found: string[] = [];
  for (const [at, request] of list.entries()) {
    if (at % 25 === 0) await t.owner.query("delete from rate_limit");
    const body = request.method === "GET" || request.method === "DELETE" ? undefined : {};
    const { status, body: answer } = await send(who, request.method, filled(request.path), body, headers);
    const code = String(answer?.code ?? "");
    if (!right({ status, code }, request)) found.push(`${request.name}: ${status} ${code}`);
  }
  return found;
}

test("a request that forgot to ask who is there is closed all the same", async () => {
  const app = await buildApp(t.db);
  const forgot = async () => ({ told: "everything" });
  app.get("/v1/staff/forgot", forgot);
  app.post("/v1/staff/forgot", forgot);
  app.post("/v1/me/forgot", forgot);
  const ask = async (method: "GET" | "POST", url: string, who?: Client) => {
    const headers = { origin: env.SITE_URL, ...(who && { cookie: `${SESSION_COOKIE}=${who.cookie}` }) };
    const reply = await app.inject({ method, url, headers, ...(method === "POST" && { payload: {} }) });
    return `${reply.statusCode} ${reply.json().code ?? reply.json().told}`;
  };
  try {
    for (const method of ["GET", "POST"] as const) {
      expect(await ask(method, "/v1/staff/forgot")).toBe("401 SIGN_IN");
      expect(await ask(method, "/v1/staff/forgot", people.member)).toBe("403 NOT_ALLOWED");
      expect(await ask(method, "/v1/staff/forgot", people.support)).toBe("200 everything");
    }
    expect(await ask("POST", "/v1/me/forgot")).toBe("401 SIGN_IN");
    expect(await ask("POST", "/v1/me/forgot", people.member)).toBe("200 everything");
  } finally {
    await app.close();
  }
});

test("the list of requests is whole", () => {
  expect(ALL.length).toBeGreaterThan(400);
  expect(STAFF.length).toBeGreaterThan(120);
  expect(SIGNED_IN.length).toBeGreaterThan(200);
});

test("a visitor gets no staff page and nothing of a signed-in person", { timeout: 120_000 }, async () => {
  const visitor = t.client();
  expect(await wrong([...STAFF, ...SIGNED_IN], visitor, ({ status }) => status === 401)).toEqual([]);
});

test("a member is refused by every request of staff, before anything else is looked at", async () => {
  expect(await wrong(STAFF, people.member!, ({ status, code }) => status === 403 && code === "NOT_ALLOWED")).toEqual(
    [],
  );
});

test.each(["reviewer", "support", "admin"])("%s staff may do what the list says, and no more", async (role) => {
  const may = (who: string) => role === "admin" || who === "Staff" || who.toLowerCase().includes(role);
  expect(await wrong(STAFF, people[role]!, ({ code }, { who }) => (code === "NOT_ALLOWED") === !may(who))).toEqual([]);
});

test("staff who signed in without a passkey open nothing", async () => {
  env.STAFF_PASSKEY = "on";
  try {
    for (const role of ["reviewer", "admin"]) {
      expect(await wrong(STAFF, people[role]!, ({ code }) => ["PASSKEY_NEEDED", "NOT_ALLOWED"].includes(code))).toEqual(
        [],
      );
    }
  } finally {
    env.STAFF_PASSKEY = "off";
  }
});

test.each([
  ["restricted", "status = 'restricted'", ["restricted", "leaving", "banned"]],
  ["leaving", "delete_after = now() + interval '7 days'", ["leaving", "banned"]],
])("a %s account uses only what is left to it", { timeout: 120_000 }, async (state, set, open) => {
  const person = await t.signIn(`A ${state} person`);
  await t.owner.query(`update account set ${set} where id = $1`, [person.id]);
  // The list says it only for changes. Reading stays possible.
  const changes = SIGNED_IN.filter(({ method, path }) => method !== "GET" && path !== "/auth/sessions/{id}");
  const last = (request: (typeof ALL)[number]) => request.path === "/auth/sessions";
  const ordered = [...changes.filter((one) => !last(one)), ...changes.filter(last)];
  expect(
    await wrong(
      ordered,
      person,
      ({ code }, { who }) => (code === "RESTRICTED") === !open.some((word) => who.includes(`also ${word}`)),
    ),
  ).toEqual([]);
});

test("a banned account has its appeal and its data, and no more", { timeout: 120_000 }, async () => {
  const person = await t.signIn("A banned person");
  await t.owner.query("update account set status = 'suspended' where id = $1", [person.id]);
  await t.owner.query("update session set scope = 'appeal' where account_id = $1", [person.id]);
  const list = SIGNED_IN.filter(({ path }) => !path.startsWith("/auth/sessions") && path !== "/live");
  expect(
    await wrong(list, person, ({ code }, { who }) => (code === "APPEAL_ONLY") === !who.includes("also banned")),
  ).toEqual([]);
  expect(await wrong(STAFF, person, ({ code }) => code === "APPEAL_ONLY")).toEqual([]);
});

test("another website can change nothing in the name of a signed-in person", { timeout: 120_000 }, async () => {
  const changes = ALL.filter(({ method }) => method !== "GET");
  const refused = ({ status, code }: { status: number; code: string }) => status === 403 && code === "WRONG_ORIGIN";
  for (const origin of ["https://evil.example.com", `${env.SITE_URL}.evil.example.com`, "null"]) {
    expect(await wrong(changes, people.member!, refused, { origin }), origin).toEqual([]);
  }
});

/** Written by hand: a request that nobody has to sign in for is a decision, and this list makes it one. */
const FOR_ANYONE = [
  "GET /auth/office/callback",
  "GET /auth/office/start",
  "GET /budgets",
  "GET /businesses",
  "GET /businesses/{id}",
  "GET /cities",
  "GET /complaints/{number}",
  "GET /dev/last-text",
  "GET /districts",
  "GET /documents/{id}/file",
  "GET /documents/{id}/pages/{page}",
  "GET /estimate",
  "GET /features",
  "GET /home",
  "GET /listing-prices",
  "GET /live",
  "GET /local-adverts",
  "GET /localities",
  "GET /localities/{id}",
  "GET /localities/{id}/areas",
  "GET /localities/{id}/listings",
  "GET /localities/{id}/prices",
  "GET /localities/{id}/reviews",
  "GET /map-names",
  "GET /place-steps",
  "GET /prices",
  "GET /professionals",
  "GET /projects",
  "GET /projects/near",
  "GET /projects/{id}",
  "GET /properties",
  "GET /properties/{id}",
  "GET /properties/{id}/distances",
  "GET /properties/{id}/history",
  "GET /properties/{id}/mine",
  "GET /properties/{id}/sellers",
  "GET /properties/{id}/similar",
  "GET /search",
  "GET /search/facets",
  "GET /search/map",
  "GET /search/words",
  "GET /sellers/{id}",
  "GET /shared-visits/{token}",
  "GET /sitemap",
  "GET /sitemap/{group}",
  "GET /states",
  "GET /trust-report",
  "GET /whatsapp/notices",
  "POST /adverts/{id}/click",
  "POST /adverts/{id}/seen",
  "POST /auth/codes",
  "POST /auth/passkey-sessions",
  "POST /auth/passkey-sessions/new",
  "POST /auth/sessions",
  "POST /capture/files",
  "POST /capture/open",
  "POST /capture/send",
  "POST /complaints",
  "POST /complaints/{number}/additions",
  "POST /complaints/{number}/appeal",
  "POST /contact-changes/stop",
  "POST /feedback",
  "POST /identity-supplier/callback",
  "POST /map-loads",
  "POST /page-faults",
  "POST /payments/notices",
  "POST /phone-calls/notices",
  "POST /referrals/answer",
  "POST /referrals/link",
  "POST /whatsapp/notices",
];

test("only the named requests are open to anyone", () => {
  const open = ALL.filter(({ who }) => !/^(Signed in|Admin|Reviewer|Support|Staff|A key of)/.test(who));
  expect(open.map(({ name }) => name).sort()).toEqual([...FOR_ANYONE].sort());
});

test("without a key of an office its interface says nothing", async () => {
  const list = ALL.filter(({ who }) => who === "A key of an office");
  const refused = ({ status, code }: { status: number; code: string }) => status === 401 && code === "KEY_ENDED";
  expect(await wrong(list, t.client(), refused)).toEqual([]);
  expect(await wrong(list, people.member!, refused)).toEqual([]);
  expect(await wrong(list, t.client(), refused, { authorization: "Bearer pk_invented" })).toEqual([]);
});
