import { afterAll, beforeAll, expect, test } from "vitest";
import { phones } from "../src/phone-calls.ts";
import { settings, switches } from "../src/settings.ts";
import { startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
const numbers = { ...settings.phoneCalls };

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  Object.assign(switches, { phoneCalls: true });
  Object.assign(settings.phoneCalls, { perPerson: 50, perDay: 1 });
  phones.use({
    name: "stand-in",
    connect: async (ask) => ({ reference: `call-${ask.ourId}` }),
    state: async () => ({ state: "ringing", seconds: null }),
    end: async () => ({ ended: true }),
    notice: () => null,
  });
});
afterAll(async () => {
  Object.assign(switches, { phoneCalls: false });
  Object.assign(settings.phoneCalls, numbers);
  phones.use(null);
  await make.stop();
  await t.stop();
});

test("only calls that are made count towards the limit of the whole site", async () => {
  const seller = await t.signIn("Called seller");
  const { offerId } = await make.live(seller);
  const chat = async (name: string) => {
    const buyer = await t.signIn(name);
    const started = await buyer.post(`/offers/${offerId}/conversations`, {
      message: { id: crypto.randomUUID(), body: "Is it free?" },
    });
    const id = started.body.id as string;
    const allow = (yes: boolean) => seller.put(`/conversations/${id}/call-permission`, { allow: yes });
    await buyer.put(`/conversations/${id}/call-permission`, { allow: true });
    return { allow, call: () => buyer.post(`/conversations/${id}/phone-calls`) };
  };
  const first = await chat("First caller");
  const stranger = await t.signIn("Stranger");
  for (let i = 0; i < 3; i++) {
    expect((await stranger.post(`/conversations/${crypto.randomUUID()}/phone-calls`)).status).toBe(404);
  }
  await first.allow(false);
  expect((await first.call()).body.code).toBe("CALLS_OFF");
  await first.allow(true);
  expect((await first.call()).status).toBe(201);

  const second = await chat("Second caller");
  await second.allow(true);
  expect((await second.call()).body.code).toBe("TOO_MANY");
});
