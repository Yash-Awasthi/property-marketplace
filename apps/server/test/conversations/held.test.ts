import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, test } from "vitest";
import { env } from "../../src/env.ts";
import { processDocument } from "../../src/processing.ts";
import { switches } from "../../src/settings.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let seller: Client;
let reviewer: Client;
let offerId: string;

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  seller = await t.signIn("Seller");
  ({ offerId } = await make.live(seller));
  reviewer = await make.staffMember("reviewer");
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const text = (body: string, id = crypto.randomUUID()) => ({ id, body });
async function chatOf(name: string) {
  const buyer = await t.signIn(name);
  const made = await buyer.post(`/offers/${offerId}/conversations`, { message: text("Is it available?") });
  expect(made.status).toBe(201);
  const id = made.body.id as string;
  const send = (body: string, key = crypto.randomUUID()) =>
    buyer.post(`/conversations/${id}/messages`, text(body, key));
  return { buyer, id, send };
}
const bodies = async (who: Client, id: string) =>
  (await who.get(`/conversations/${id}/messages`)).body.items.map((item: { body: string }) => item.body);
const waiting = async (id: string) =>
  (await reviewer.get("/staff/queues/held-messages")).body.items.find((row: { id: string }) => row.id === id);
const decide = async (id: string, release: boolean) => {
  await reviewer.post(`/staff/queues/held-messages/${id}/claim`);
  return reviewer.post(`/staff/held-messages/${id}/decision`, { release, reason: "Looked at the message" });
};

test("a held message is not delivered, its sender learns why, and sending it again changes nothing", async () => {
  const { buyer, id, send } = await chatOf("Held Buyer");
  const key = crypto.randomUUID();
  const first = await send("मेरा नंबर नौ आठ सात छह पाँच चार तीन दो एक शून्य है", key);
  expect(first.body).toEqual({ id: key, held: "contact" });
  expect((await send("मेरा नंबर नौ आठ सात छह पाँच चार तीन दो एक शून्य है", key)).body.held).toBe("contact");
  expect((await send("I have another plot, not on this site")).body.held).toBe("unlisted");
  expect(await bodies(seller, id)).toEqual(["Is it available?"]);
  const { items } = (await buyer.get(`/conversations/${id}/held`)).body;
  expect(items.map((item: { reason: string; state: string }) => [item.reason, item.state])).toEqual([
    ["contact", "held"],
    ["unlisted", "held"],
  ]);
  // The other side never learns that something was held.
  expect((await seller.get(`/conversations/${id}/held`)).body.items).toEqual([]);
  // Nobody else can use the id of a held message.
  expect((await seller.post(`/conversations/${id}/messages`, text("98765 43210", key))).status).toBe(409);
  // A decided message without a contact goes through as before.
  expect((await send("Can we meet at 11?")).body.sequence).toBe(2);
});

test("the second half of a number is held, and the first message of a chat is refused where it was typed", async () => {
  const { send } = await chatOf("Split Buyer");
  expect((await send("98765")).body.sequence).toBe(2);
  expect((await send("43210")).body.held).toBe("split_number");
  const other = await t.signIn("First Buyer");
  const refused = await other.post(`/offers/${offerId}/conversations`, { message: text("Call 98765 43210") });
  expect(refused.status).toBe(400);
  expect(refused.body.problems).toEqual({ message: { code: "contact_in_text" } });
  expect((await other.get("/conversations")).body.items).toEqual([]);
});

test("the form of the property page holds the pieces of a number in a chat that exists", async () => {
  const { buyer, id, send } = await chatOf("Page Buyer");
  expect((await send("98765")).body.sequence).toBe(2);
  const key = crypto.randomUUID();
  const again = await buyer.post(`/offers/${offerId}/conversations`, { message: text("43210", key) });
  expect(again.status).toBe(201);
  expect(again.body).toEqual({ id, message: { id: key, held: "split_number" } });
  const plain = await buyer.post(`/offers/${offerId}/conversations`, { message: text("Is the road wide?") });
  expect(plain.body).toMatchObject({ id, message: { sequence: 3 } });
  expect(await bodies(seller, id)).toEqual(["Is it available?", "98765", "Is the road wide?"]);
});

test("a reviewer releases a message, and it arrives as one of its sender", async () => {
  const { buyer, id, send } = await chatOf("Wronged Buyer");
  const key = crypto.randomUUID();
  await send("My survey list is 9876543210", key);
  expect(await waiting(key)).toBeUndefined();
  const stranger = await t.signIn("Stranger");
  expect((await stranger.post(`/me/held-messages/${key}/review`, {})).body.code).toBe("WRONG_STEP");
  expect((await buyer.post(`/me/held-messages/${key}/review`, {})).body.state).toBe("review");
  expect((await waiting(key)).body).toBe("My survey list is 9876543210");
  expect((await decide(key, true)).body).toEqual({ state: "released", delivered: true });
  expect(await bodies(seller, id)).toEqual(["Is it available?", "My survey list is 9876543210"]);
  expect((await buyer.get(`/conversations/${id}/held`)).body.items).toEqual([]);
  expect((await decide(key, false)).body.code).toBe("WRONG_STEP");
});

test("three confirmed cases make a case about the sender", async () => {
  const { buyer, id, send } = await chatOf("Evading Buyer");
  const keys = [1, 2, 3].map(() => crypto.randomUUID());
  for (const [at, key] of keys.entries()) await send(`Call 98765 4321${at}`, key);
  // Nobody asked, but after the third a person looks at all of them.
  const { items } = (await buyer.get(`/conversations/${id}/held`)).body;
  expect(items.map((item: { state: string }) => item.state)).toEqual(["review", "review", "review"]);
  const signals = async () =>
    (
      await t.owner.query("select details from fraud_signal where account_id = $1 and kind = 'contact_sharing'", [
        buyer.id,
      ])
    ).rows;
  await decide(keys[0]!, false);
  await decide(keys[1]!, false);
  expect(await signals()).toEqual([]);
  await decide(keys[2]!, false);
  expect(await signals()).toEqual([{ details: { messages: 3 } }]);
  expect(await bodies(seller, id)).toEqual(["Is it available?"]);
});

test("a released message of a chat with a block is not delivered, and its sender is told", async () => {
  const { buyer, id, send } = await chatOf("Blocked Buyer");
  const key = crypto.randomUUID();
  await send("98765 43210", key);
  await buyer.post(`/me/held-messages/${key}/review`, {});
  await seller.put(`/me/blocks/${buyer.id}`, {});
  expect((await decide(key, true)).body).toEqual({ state: "released", delivered: false });
  const told = await t.owner.query("select template from notification where account_id = $1", [buyer.id]);
  expect(told.rows.map((row) => row.template)).toContain("message_too_late");
  expect(await bodies(seller, id)).toEqual(["Is it available?"]);
});

test("the language model decides only what the rules let through, and chat goes on without it", async () => {
  const asked: string[] = [];
  let answer = "hold";
  const model = createServer((request, response) => {
    let body = "";
    request.on("data", (part) => {
      body += part;
    });
    request.on("end", () => {
      asked.push(JSON.parse(body).messages[0].content);
      response.setHeader("content-type", "application/json");
      if (answer === "fault") response.statusCode = 500;
      response.end(JSON.stringify({ content: [{ type: "text", text: answer }] }));
    });
  });
  await new Promise<void>((done) => model.listen(0, "127.0.0.1", done));
  const before = { url: env.MESSAGE_MODEL_URL, key: env.MESSAGE_MODEL_KEY };
  Object.assign(env, {
    MESSAGE_MODEL_URL: `http://127.0.0.1:${(model.address() as AddressInfo).port}`,
    MESSAGE_MODEL_KEY: "test",
  });
  switches.messageModel = true;
  try {
    const first = await t.signIn("Model First Buyer");
    const refused = await first.post(`/offers/${offerId}/conversations`, { message: text("Find me elsewhere") });
    expect(refused.body.problems).toEqual({ message: { code: "stay_here" } });
    expect((await first.get("/conversations")).body.items).toEqual([]);
    answer = "unsure";
    const opening = crypto.randomUUID();
    const opened = await first.post(`/offers/${offerId}/conversations`, { message: text("You know me", opening) });
    expect(opened.status).toBe(201);
    expect((await waiting(opening)).state).toBe("sample");
    answer = "allow";
    const { id, send } = await chatOf("Model Buyer");
    asked.length = 0;
    answer = "hold";
    expect((await send("Look for me where the birds sing")).body.held).toBe("model");
    expect((await send("98765 43210")).body.held).toBe("contact");
    expect(asked).toEqual(["<message>Look for me where the birds sing</message>"]);
    answer = "unsure";
    const key = crypto.randomUUID();
    expect((await send("You know where to find me", key)).body.sequence).toBe(2);
    expect((await waiting(key)).state).toBe("sample");
    expect((await decide(key, true)).body.state).toBe("released");
    answer = "fault";
    expect((await send("The road is wide")).body.sequence).toBe(3);
    expect(await bodies(seller, id)).toHaveLength(3);
  } finally {
    switches.messageModel = false;
    Object.assign(env, { MESSAGE_MODEL_URL: before.url, MESSAGE_MODEL_KEY: before.key });
    model.close();
  }
});

test("a visiting card in a chat is refused, and a file name with a number is replaced", async () => {
  const { buyer, id } = await chatOf("Card Buyer");
  const pdf = (line: string) =>
    Buffer.from(
      `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length ${line.length + 34}>>stream\nBT /F1 18 Tf 20 100 Td (${line}) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF`,
    );
  const card = await make.document(buyer, "chat", pdf("Raj Plots 98765 43210"));
  await processDocument(t.db, card);
  const state = async (file: string) =>
    (await t.owner.query("select state, rejected_reason from document where id = $1", [file])).rows[0];
  expect(await state(card)).toEqual({ state: "rejected", rejected_reason: "contact_in_file" });
  const plan = await make.document(buyer, "chat", pdf("Khasra 48/1 area 1200"));
  await processDocument(t.db, plan);
  expect((await state(plan)).state).toBe("ready");
  const sent = await buyer.post(`/conversations/${id}/messages`, {
    ...text("Raj 98765 43210.pdf"),
    documentId: plan,
  });
  expect(sent.status).toBe(201);
  expect((await bodies(seller, id)).at(-1)).toBe("file.pdf");
});
