import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { sha256 } from "../src/crypto.ts";
import { type AccountState, refusal, ruleFor } from "../src/restriction.ts";
import { startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

const disk = vi.hoisted(() => ({ full: false }));
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  const writeFile: typeof real.writeFile = (path, ...rest) =>
    disk.full && typeof path === "string" && path.includes(".ready-")
      ? Promise.reject(Object.assign(new Error("no space"), { code: "ENOSPC" }))
      : real.writeFile(path, ...rest);
  return { ...real, default: { ...real, writeFile }, writeFile };
});

let t: Test;
let make: ReturnType<typeof maker>;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

test("every route that changes something says who may use it", () => {
  expect(t.app.withoutRule).toEqual([]);
});

test.each<[string, string, AccountState[]]>([
  ["GET", "/v1/search", ["active", "restricted", "leaving"]],
  ["POST", "/v1/offers", ["active"]],
  ["PATCH", "/v1/uploads/:table/:id", ["active"]],
  ["POST", "/v1/offers/:id/conversations", ["active"]],
  ["POST", "/v1/conversations/:id/calls", ["active"]],
  ["POST", "/v1/conversations/:id/visits", ["active"]],
  ["POST", "/v1/conversations/:id/messages", ["active", "restricted"]],
  ["POST", "/v1/complaints", ["active", "restricted", "leaving"]],
  ["POST", "/v1/offers/:id/appeal", ["active", "restricted", "leaving", "suspended"]],
  ["POST", "/v1/me/data-requests", ["active", "restricted", "leaving", "suspended"]],
  ["POST", "/v1/staff/offers/:id/decision", ["active"]],
  ["POST", "/v1/a-new-route", ["active"]],
])("%s %s is open to the right accounts", (method, url, allowed) => {
  const states: AccountState[] = ["active", "restricted", "leaving", "suspended"];
  expect(states.filter((state) => !refusal(state, ruleFor(method, url)))).toEqual(allowed);
});

test("a restricted person answers in a chat but starts nothing new", async () => {
  const seller = await t.signIn("Seller");
  const { offerId } = await make.live(seller);
  const buyer = await t.signIn("Buyer");
  const chat = await buyer.post(`/offers/${offerId}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Hello" },
  });
  await t.owner.query("update account set status = 'restricted' where id = $1", [buyer.id]);
  const message = { id: crypto.randomUUID(), body: "Still here" };
  expect((await buyer.post(`/conversations/${chat.body.id}/messages`, message)).status).toBeLessThan(300);
  const refused = await buyer.post(`/conversations/${chat.body.id}/visits`, { startsAt: new Date().toISOString() });
  expect(refused).toMatchObject({ status: 403, body: { code: "RESTRICTED", state: "restricted" } });
  expect((await buyer.get("/me")).status).toBe(200);
});

test("a person who leaves reads and stops there", async () => {
  const who = await t.signIn("Leaving");
  await t.owner.query("update account set delete_after = now() + interval '7 days' where id = $1", [who.id]);
  expect((await who.get("/me")).status).toBe(200);
  expect((await who.patch("/me", { name: "Other" })).body.code).toBe("RESTRICTED");
});

test("a banned person comes in only by a session for the appeal", async () => {
  const who = await t.signIn("Banned");
  await t.owner.query("update account set status = 'suspended' where id = $1", [who.id]);
  expect((await who.get("/me")).status).toBe(401);
  await t.owner.query("update session set scope = 'appeal' where account_id = $1", [who.id]);
  expect((await who.get("/me")).status).toBe(200);
  expect((await who.get("/conversations")).body.code).toBe("APPEAL_ONLY");
  expect((await who.put("/me/saved/00000000-0000-7000-8000-000000000001")).body.code).toBe("APPEAL_ONLY");
  // Public pages stay open, as for anybody.
  expect((await who.get("/states")).status).toBe(200);
  // If the ban is lifted, this session does not become a full one.
  await t.owner.query("update account set status = 'active' where id = $1", [who.id]);
  expect((await who.get("/me")).status).toBe(401);
});

test("limits count a person and their address apart", async () => {
  const [one, two] = [await t.signIn("One"), await t.signIn("Two")];
  const ask = async (cookie: string, times: number) => {
    const replies = await Promise.all(
      Array.from({ length: times }, () =>
        t.app.inject({ url: "/v1/projects", remoteAddress: "10.99.0.1", cookies: { session: cookie } }),
      ),
    );
    return replies.map((reply) => reply.statusCode);
  };
  // Not across a change of the minute.
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 10_000) await new Promise((done) => setTimeout(done, left + 50));
  const first = await ask(one.cookie!, 70);
  expect(first.filter((status) => status === 429)).toHaveLength(10);
  expect(await ask(two.cookie!, 5)).toEqual([200, 200, 200, 200, 200]);
  const again = await t.app.inject({
    url: "/v1/projects",
    remoteAddress: "10.99.0.1",
    cookies: { session: one.cookie! },
  });
  expect(Number(again.headers["retry-after"])).toBeGreaterThan(0);
  const { rows } = await t.owner.query("select bucket from rate_limit where bucket like $1", [
    `read:search:${one.id}:%`,
  ]);
  expect(rows).toHaveLength(1);
}, 30_000);

test("two addresses of one IPv6 home share a limit", async () => {
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 10_000) await new Promise((done) => setTimeout(done, left + 50));
  const ask = (remoteAddress: string) => t.app.inject({ url: "/v1/sitemap", remoteAddress });
  for (let i = 0; i < 100; i++) expect((await ask("2001:db8:1:2::1")).statusCode).toBe(200);
  expect((await ask("2001:db8:1:2:ffff::9")).statusCode).toBe(429);
  expect((await ask("2001:db8:1:3::1")).statusCode).toBe(200);
}, 30_000);

test("a field error has a code beside the English text", async () => {
  const who = await t.signIn("Form");
  const { body } = await who.patch("/me", { name: "", quietFrom: 30, language: "fr", other: 1 });
  expect(body.code).toBe("BAD_REQUEST");
  expect(body.fields.name).toBeTypeOf("string");
  expect(body.problems).toMatchObject({
    name: { code: "needed" },
    quietFrom: { code: "too_large", values: { most: 23 } },
    language: { code: "wrong_choice" },
  });
});

test("a fresh check ends after five minutes", async () => {
  const who = await t.signIn("Fresh");
  const fresh = async () => {
    const { rows } = await t.owner.query("select fresh_until, created_at from session where token_hash = $1", [
      sha256(who.cookie!),
    ]);
    return rows[0];
  };
  expect(await fresh()).toMatchObject({ fresh_until: null });
  const ask = () => who.post("/me/contacts", { contact: `fresh-${crypto.randomUUID()}@example.com` });
  expect((await ask()).status).toBe(202);
  await t.owner.query("update session set created_at = now() - interval '6 minutes' where account_id = $1", [who.id]);
  expect((await who.get("/me")).status).toBe(200);
  expect((await ask()).body.code).toBe("FRESH_CHECK");
});

test("ready says no when nothing can be written, and asks for no session", async () => {
  const ask = () => t.app.inject({ url: "/health/ready", cookies: { session: "not-a-session" } });
  expect((await ask()).statusCode).toBe(200);
  disk.full = true;
  // The answer is kept for half a minute.
  expect((await ask()).statusCode).toBe(200);
  const later = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31_000);
  const reply = await ask();
  later.mockRestore();
  disk.full = false;
  expect([reply.statusCode, reply.json().code]).toEqual([503, "TRY_LATER"]);
  expect((await t.app.inject({ url: "/health/live" })).statusCode).toBe(200);
});
