import { afterAll, beforeAll, expect, test } from "vitest";
import { env } from "../src/env.ts";
import { startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
});
afterAll(async () => {
  await make.worker.destroy();
  await t.stop();
});

const checkedSeller = async () => {
  const seller = await t.signIn("Seller");
  await make.verify(seller);
  return seller;
};

test("a person is found only by an exact number, by staff, with a reason that is kept", async () => {
  const [reviewer] = await make.reviewers();
  const person = await t.signIn("Findable Person");
  const look = { who: person.phone, reason: "Asked for help by phone" };
  expect((await person.post("/staff/accounts/find", look)).status).toBe(403);
  expect((await reviewer!.post("/staff/accounts/find", { who: person.phone })).status).toBe(400);
  expect((await reviewer!.post("/staff/accounts/find", { ...look, who: "9000099999" })).status).toBe(404);

  const found = await reviewer!.post("/staff/accounts/find", look);
  expect(found.body).toMatchObject({ id: person.id, displayName: "Findable Person", status: "active", liveOffers: 0 });
  expect(JSON.stringify(found.body)).not.toContain(person.phone.slice(3));
  const { rows } = await t.owner.query(
    "select reason from audit_event where action = 'account.find' and subject_id = $1",
    [person.id],
  );
  expect(rows).toEqual([{ reason: look.reason }]);
});

test("only the two people in a chat can report its messages, and the report names the chat", async () => {
  const [reviewer] = await make.reviewers();
  const seller = await checkedSeller();
  const { offerId } = await make.live(seller);
  const buyer = await t.signIn("Reporter");
  const chat = await buyer.post(`/offers/${offerId}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Is it available?" },
  });
  const conversationId = chat.body.id;
  const message = { id: crypto.randomUUID(), body: "Send 5000 first" };
  await seller.post(`/conversations/${conversationId}/messages`, message);

  const report = { category: "fraud", subjectType: "message", subjectId: message.id, description: "Asks for money" };
  const outsider = await t.signIn("Outsider");
  expect((await outsider.post("/complaints", report)).status).toBe(404);
  const made = await buyer.post("/complaints", report);
  expect(made.status).toBe(201);
  const seen = await reviewer!.get(`/staff/complaints/${made.body.number}`);
  expect(seen.body.conversationId).toBe(conversationId);
  expect((await reviewer!.get(`/staff/conversations/${conversationId}/messages`)).status).toBe(404);
});

test("search engines get public properties only, and never the demonstration ones", async () => {
  const seller = await checkedSeller();
  const { propertyId, offerId } = await make.live(seller);
  const listed = async () => (await t.client().get("/sitemap")).body.items.map((item: { id: string }) => item.id);
  expect(await listed()).toContain(propertyId);
  await t.owner.query(`update property set details = details || '{"demonstration": true}' where id = $1`, [propertyId]);
  expect(await listed()).not.toContain(propertyId);
  await t.owner.query("update property set details = details - 'demonstration' where id = $1", [propertyId]);
  await seller.post(`/offers/${offerId}/close`, { reason: "sold" });
  expect(await listed()).not.toContain(propertyId);
});

test("staff work opens only in a session started with a passkey", async () => {
  const person = await t.signIn("New Reviewer");
  await t.makeStaff(person.id, "reviewer");
  env.STAFF_PASSKEY = "on";
  try {
    expect((await person.get("/staff/queues")).body.code).toBe("PASSKEY_NEEDED");
    // The first passkey can be added after a code. Later ones need the first, or a stolen number would be enough.
    expect((await person.post("/auth/passkeys/new")).status).toBe(200);
    await t.owner.query(
      "insert into passkey (credential_id, account_id, public_key, name) values ($1, $2, '\x01', 'Key')",
      [Buffer.from(person.id), person.id],
    );
    expect((await person.post("/auth/passkeys/new")).body.code).toBe("PASSKEY_NEEDED");
    const key = Buffer.from(person.id).toString("base64url");
    expect((await person.delete(`/auth/passkeys/${key}`)).body.code).toBe("PASSKEY_NEEDED");
    await t.owner.query("update session set with_passkey = true where account_id = $1", [person.id]);
    expect((await person.get("/staff/queues")).status).toBe(200);
  } finally {
    env.STAFF_PASSKEY = "off";
  }
});

test("the list of joined properties is for reviewers", async () => {
  const [reviewer] = await make.reviewers();
  const member = await t.signIn("Member");
  expect((await member.get("/staff/merges")).status).toBe(403);
  expect((await reviewer!.get("/staff/merges")).body.items).toBeInstanceOf(Array);
});
