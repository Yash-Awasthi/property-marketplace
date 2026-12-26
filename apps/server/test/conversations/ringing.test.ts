import { afterAll, beforeAll, expect, test, vi } from "vitest";

const sent = vi.hoisted(() => {
  process.env.PUSH_PUBLIC_KEY = "public";
  process.env.PUSH_PRIVATE_KEY = "private";
  return [] as { to: string; text: string; url: string; tag: string; seconds: number }[];
});
vi.mock("web-push", () => ({
  setVapidDetails: () => {},
  sendNotification: async ({ endpoint }: { endpoint: string }, body: string, { TTL }: { TTL: number }) =>
    void sent.push({ to: endpoint, ...JSON.parse(body), seconds: TTL }),
}));

import { startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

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

test("a call rings in the browsers of the other person, and a stopped one gives way to a missed call", async () => {
  const seller = await t.signIn("Rung seller");
  const { offerId } = await make.live(seller);
  const buyer = await t.signIn("Ringing buyer");
  const chat = await buyer.post(`/offers/${offerId}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Is it still available?" },
  });
  const id = chat.body.id as string;
  for (const who of [buyer, seller]) {
    await who.put(`/conversations/${id}/call-permission`, { allow: true });
    await t.owner.query(
      "insert into push_subscription (endpoint, account_id, keys, session_id) select $1, $2, '{}', id from session where account_id = $2",
      [`https://push.example.com/${who.id}`, who.id],
    );
  }
  const call = async () => (await buyer.post(`/conversations/${id}/calls`, { medium: "browser_voice" })).body.id;

  const first = await call();
  await expect.poll(() => sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ to: `https://push.example.com/${seller.id}`, tag: `call-${id}`, seconds: 45 });
  expect(sent[0]!.text).toMatch(/^Ringing buyer is calling about the house in /);
  expect(sent[0]!.url).toContain(`/account/messages/${id}`);
  await buyer.post(`/calls/${first}/end`);
  await expect.poll(() => sent).toHaveLength(2);
  expect(sent[1]).toMatchObject({ to: sent[0]!.to, tag: `call-${id}` });
  expect(sent[1]!.text).not.toContain("is calling");

  await t.owner.query(
    "insert into notification_choice (account_id, topic, channel, enabled) values ($1, 'messages', 'browser', false)",
    [seller.id],
  );
  await buyer.post(`/calls/${await call()}/end`);
  await new Promise((done) => setTimeout(done, 500));
  expect(sent).toHaveLength(2);
});
