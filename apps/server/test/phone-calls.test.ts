import { afterAll, afterEach, beforeAll, expect, test } from "vitest";
import { type PhoneSupplier, phones, watchPhoneCalls } from "../src/phone-calls.ts";
import { settings, switches } from "../src/settings.ts";
import { startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
type Person = Awaited<ReturnType<Test["signIn"]>>;
let seller: Person;
let offerId: string;
const numbers = { ...settings.phoneCalls };

const row = async (text: string, values: unknown[] = []) => (await t.owner.query(text, values)).rows[0];
let ended: string[] = [];
let asked: { caller: string; other: string }[] = [];
const use = (script: Partial<PhoneSupplier> = {}) => {
  [ended, asked] = [[], []];
  phones.use({
    name: "stand-in",
    connect: async (ask) => {
      asked.push(ask);
      return { reference: `call-${ask.ourId}` };
    },
    state: async () => ({ state: "ringing", seconds: null }),
    end: async (reference) => {
      ended.push(reference);
      return { ended: true };
    },
    notice: (raw, headers) => (headers["x-from"] === "supplier" ? raw.toString() : null),
    ...script,
  });
};
const stateOf = (id: string) =>
  row(
    "select c.outcome, c.ended_at is not null as over, p.state, p.number_returned_at is not null as returned from call_record c join phone_call p on p.call_id = c.id where c.id = $1",
    [id],
  );

async function chat(name: string) {
  const buyer = await t.signIn(name);
  const started = await buyer.post(`/offers/${offerId}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Is it free?" },
  });
  const id = started.body.id as string;
  for (const who of [buyer, seller]) await who.put(`/conversations/${id}/call-permission`, { allow: true });
  return { buyer, id, call: () => buyer.post(`/conversations/${id}/phone-calls`) };
}

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  Object.assign(switches, { phoneCalls: true });
  Object.assign(settings.phoneCalls, { perPerson: 50 });
  seller = await t.signIn("Seller");
  ({ offerId } = await make.live(seller));
  use();
});
afterEach(() => use());
afterAll(async () => {
  Object.assign(switches, { phoneCalls: false });
  Object.assign(settings.phoneCalls, numbers);
  phones.use(null);
  await make.stop();
  await t.stop();
});

test("both phones ring, and no answer holds a number", async () => {
  const { buyer, id, call } = await chat("Caller");
  const made = await call();
  expect(made.status).toBe(201);
  await watchPhoneCalls(make.worker);
  expect(asked[0]!.caller).toContain(buyer.phone.slice(-10));
  expect(asked[0]!.other).toContain(seller.phone.slice(-10));
  const answers = [
    made.body,
    (await buyer.get(`/conversations/${id}`)).body,
    (await seller.get(`/conversations/${id}`)).body,
  ];
  for (const phone of [buyer.phone, seller.phone]) expect(JSON.stringify(answers)).not.toContain(phone.slice(-10));
  // One call at a time.
  expect((await call()).body.code).toBe("WRONG_STEP");
  use({ state: async () => ({ state: "talking", seconds: null }) });
  await watchPhoneCalls(make.worker);
  expect(await stateOf(made.body.id)).toMatchObject({ outcome: "answered", over: false, state: "talking" });
  use({ state: async () => ({ state: "ended", seconds: 64 }) });
  await watchPhoneCalls(make.worker);
  await watchPhoneCalls(make.worker);
  expect(await stateOf(made.body.id)).toEqual({ outcome: "ended", over: true, state: "ended", returned: true });
});

test("the same permission and block as for other calls", async () => {
  const { buyer, id, call } = await chat("Not allowed");
  await seller.put(`/conversations/${id}/call-permission`, { allow: false });
  expect((await call()).body.code).toBe("CALLS_OFF");
  const night = "update account set quiet_from = 0, quiet_to = 23 where id = $1";
  await seller.put(`/conversations/${id}/call-permission`, { allow: true });
  await buyer.put(`/conversations/${id}/call-permission`, { allow: false });
  await t.owner.query(night, [seller.id]);
  const hour = new Date().toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit" });
  if (hour !== "23") expect((await call()).body.code).toBe("QUIET_HOURS");
  await t.owner
    .query("update account set quiet_from = null, quiet_to = null where id = $1", [seller.id])
    .catch(() => t.owner.query("update account set quiet_from = 0, quiet_to = 0 where id = $1", [seller.id]));
  expect(asked).toEqual([]);
});

test("a block during the call ends it and gives the number back", async () => {
  const { buyer, call } = await chat("Rude caller");
  const { id } = (await call()).body;
  await watchPhoneCalls(make.worker);
  use({ state: async () => ({ state: "talking", seconds: null }) });
  await watchPhoneCalls(make.worker);
  expect((await seller.put(`/me/blocks/${buyer.id}`)).status).toBeLessThan(300);
  await watchPhoneCalls(make.worker);
  expect(ended).toEqual([`call-${id}`]);
  expect(await stateOf(id)).toMatchObject({ over: true, returned: true });
  expect((await call()).status).toBe(403);
});

test("the supplier is down: the call is over at once, and a number is asked back until it is", async () => {
  const { call, buyer } = await chat("Bad line");
  const down = async () => {
    throw new Error("+919812345678 is not reachable");
  };
  use({ connect: down });
  const lost = (await call()).body.id;
  await watchPhoneCalls(make.worker);
  expect((await buyer.get(`/calls/${lost}`)).body).toEqual({ outcome: "failed", ended: true });
  use();
  const { id } = (await call()).body;
  await watchPhoneCalls(make.worker);
  expect((await buyer.post(`/calls/${id}/end`)).status).toBe(200);
  use({ end: down });
  await watchPhoneCalls(make.worker);
  expect((await stateOf(id)).returned).toBe(false);
  // Also when calls to phones are switched off meanwhile.
  Object.assign(switches, { phoneCalls: false });
  use();
  await watchPhoneCalls(make.worker);
  Object.assign(switches, { phoneCalls: true });
  expect((await stateOf(id)).returned).toBe(true);
});

test("a lost answer is asked for again with the same id", async () => {
  const { call } = await chat("Lost answer");
  const ids: string[] = [];
  use({
    connect: async ({ ourId }) => {
      ids.push(ourId);
      if (ids.length === 1) throw new Error("no answer in time");
      return { reference: `call-${ourId}` };
    },
  });
  const { id } = (await call()).body;
  await watchPhoneCalls(make.worker);
  expect(ids).toEqual([id, id]);
  expect(await stateOf(id)).toMatchObject({ over: false, state: "ringing" });
});

test("both sides need a phone", async () => {
  const { id } = await chat("Buyer with a phone");
  const swap = (from: string, to: string) =>
    t.owner.query(
      `update account set ${to}_hash = ${from}_hash, ${to}_encrypted = ${from}_encrypted, ${from}_hash = null, ${from}_encrypted = null
       where id = $1`,
      [seller.id],
    );
  await swap("phone", "email");
  expect((await seller.post(`/conversations/${id}/phone-calls`)).body.code).toBe("CALLS_OFF");
  await swap("email", "phone");
});
test("a call that is too long ends, and a forged message changes nothing", async () => {
  const { call } = await chat("Long talker");
  const { id } = (await call()).body;
  await watchPhoneCalls(make.worker);
  const news = (from: string) =>
    t.app.inject({
      method: "POST",
      url: "/v1/phone-calls/notices",
      headers: { "x-from": from, "content-type": "text/plain" },
      payload: `call-${id}`,
    });
  use({ state: async () => ({ state: "talking", seconds: null }) });
  await news("somebody");
  expect((await stateOf(id)).outcome).toBe("ringing");
  await news("supplier");
  expect((await stateOf(id)).outcome).toBe("answered");
  await t.owner.query("update phone_call set number_ends_at = now() - interval '1 second' where call_id = $1", [id]);
  await watchPhoneCalls(make.worker);
  expect(await stateOf(id)).toMatchObject({ outcome: "ended", returned: true });
});

test("one person has a limit for the day, and the switch closes it", async () => {
  const { call, buyer } = await chat("Many calls");
  Object.assign(settings.phoneCalls, { perPerson: 1 });
  const { id } = (await call()).body;
  await buyer.post(`/calls/${id}/end`);
  expect((await call()).status).toBe(429);
  Object.assign(settings.phoneCalls, { perPerson: 50 });
  Object.assign(switches, { phoneCalls: false });
  expect((await call()).body.code).toBe("SWITCHED_OFF");
  Object.assign(switches, { phoneCalls: true });
});
