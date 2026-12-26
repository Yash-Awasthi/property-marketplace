import { afterAll, beforeAll, expect, test } from "vitest";
import { env } from "../../src/env.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker, PDF } from "../make.ts";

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

const report = (who: { post: Client["post"] }, more: object = {}) =>
  who.post("/complaints", {
    category: "fake_listing",
    subjectType: "offer",
    subjectId: crypto.randomUUID(),
    description: "This house does not exist",
    ...more,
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
    // An open session of staff cannot end the account either.
    const leave = await person.post("/me/data-requests", { kind: "delete" });
    expect(leave.body.code).toBe("PASSKEY_NEEDED");
    await t.owner.query("update session set with_passkey = true where account_id = $1", [person.id]);
    expect((await person.get("/staff/queues")).status).toBe(200);
  } finally {
    env.STAFF_PASSKEY = "off";
  }
});

test("a member can open no staff page, and support cannot open papers or chats", async () => {
  const member = await t.signIn("Member");
  const support = await t.signIn("Support");
  await t.makeStaff(support.id, "support");
  const gets = ["/staff/queues", "/staff/queues/offers", "/staff/audit", "/staff/state-rules", "/staff/complaints/1"];
  for (const path of gets) expect((await member.get(path)).status, path).toBe(403);
  const access = { subjectType: "document", subjectId: crypto.randomUUID(), reason: "I want to look at it" };
  for (const who of [member, support]) expect((await who.post("/staff/access", access)).status).toBe(403);
  expect((await support.get("/staff/queues/verifications")).status).toBe(403);
  expect((await support.get("/staff/queues/complaints")).status).toBe(200);
  expect((await support.get("/staff/queues/constructor")).status).toBe(404);
});

test("private papers open only for their owner or a reviewer with a recorded reason", async () => {
  const [reviewer] = await make.reviewers();
  const owner = await t.signIn("Paper owner");
  const other = await t.signIn("Curious");
  const id = await make.document(owner, "identity");
  const link = (await owner.get(`/documents/${id}/link`)).body.url.replace("/v1", "");
  expect((await owner.get(link)).body.equals(PDF)).toBe(true);
  expect((await other.get(link)).status).toBe(404);
  expect((await other.get(`/documents/${id}/link`)).status).toBe(404);
  expect((await reviewer.get(`/documents/${id}/link`)).status).toBe(404);
  const access = { subjectType: "document", subjectId: id, reason: "Checking the identity card" };
  // Nothing waits for this paper, so a typed reason alone opens nothing.
  expect(await reviewer.post("/staff/access", access)).toMatchObject({ status: 403, body: { code: "CASE_NEEDED" } });
  const check = await owner.post("/me/verifications", { kind: "identity", documentId: id });
  expect((await reviewer.post("/staff/access", access)).status).toBe(201);
  expect((await reviewer.get(`/documents/${id}/link`)).status).toBe(200);
  const { rows } = await t.owner.query("select action, actor_id from audit_event where subject_id = $1 order by id", [
    id,
  ]);
  expect(rows.map((row) => row.action)).toEqual(["document.open", "access.open", "document.open"]);
  expect(rows[2].actor_id).toBe(reviewer.id);

  // It ends by itself, and a decided check does not open it again.
  await t.owner.query(
    "update staff_access set created_at = now() - interval '1 hour', expires_at = now() - interval '1 minute' where subject_id = $1",
    [id],
  );
  expect((await reviewer.get(`/documents/${id}/link`)).status).toBe(404);
  await reviewer.post(`/staff/verifications/${check.body.id}/decision`, { result: "failed", reason: "Not readable" });
  expect((await reviewer.post("/staff/access", access)).body.code).toBe("CASE_NEEDED");
});

test("a private chat opens for staff only with a named report", async () => {
  const [reviewer] = await make.reviewers();
  const seller = await t.signIn("Chat owner");
  const { offerId } = await make.live(seller);
  const buyer = await t.signIn("Chat buyer");
  const chat = await buyer.post(`/offers/${offerId}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Hello" },
  });
  const path = `/staff/conversations/${chat.body.id}/messages`;
  expect((await reviewer.get(path)).status).toBe(404);
  const access = { subjectType: "conversation", subjectId: chat.body.id, reason: "Reported for a fee request" };
  expect((await reviewer.post("/staff/access", access)).status).toBe(400);
  // A report about something else, or by the reviewer, does not open this chat.
  const { rows } = await t.owner.query("select id from message where conversation_id = $1", [chat.body.id]);
  const other = await report(buyer, { category: "fraud" });
  const { rows: own } = await t.owner.query(
    "insert into complaint (category, subject_type, subject_id, conversation_id, raised_by, description, acknowledge_by, resolve_by) values ('fraud', 'message', $1, $2, $3, 'By the reviewer', now(), now()) returning number",
    [rows[0].id, chat.body.id, reviewer.id],
  );
  for (const complaint of [other.body.number, Number(own[0].number)]) {
    expect((await reviewer.post("/staff/access", { ...access, complaint })).body.code).toBe("CASE_NEEDED");
  }
  const { number } = (await report(buyer, { category: "fraud", subjectType: "message", subjectId: rows[0].id })).body;
  expect((await reviewer.post("/staff/access", { ...access, complaint: number })).status).toBe(201);
  expect((await reviewer.get(path)).body.items).toHaveLength(1);
  const send = await reviewer.post(`/conversations/${chat.body.id}/messages`, {
    id: crypto.randomUUID(),
    body: "As you",
  });
  expect(send.status).toBe(404);
});

test("a legal order opens the chat it names, and only that one", async () => {
  const [reviewer] = await make.reviewers();
  const { offerId } = await make.live(await t.signIn("Order seller"));
  const start = async (name: string) => {
    const buyer = await t.signIn(name);
    const message = { id: crypto.randomUUID(), body: "Hello" };
    return (await buyer.post(`/offers/${offerId}/conversations`, { message })).body.id as string;
  };
  const [named, other] = [await start("Named buyer"), await start("Other buyer")];
  const { rows } = await t.owner.query(
    "insert into legal_order (kind, authority, reference, demand, subject_type, subject_id, received_at, due_at, recorded_by) values ('court', 'High Court', 'X/7', 'Give the chat', 'conversation', $1, now(), now() + interval '3 hours', $2) returning number",
    [named, reviewer.id],
  );
  const order = Number(rows[0].number);
  const open = (subjectId: string) =>
    reviewer.post("/staff/access", { subjectType: "conversation", subjectId, order, reason: "Order of the court" });
  expect((await open(named)).status).toBe(201);
  expect((await open(other)).body.code).toBe("CASE_NEEDED");
});

test("very many openings in an hour reach the administrators", async () => {
  const curious = await make.staffMember("reviewer", "Curious reviewer");
  const admin = await make.staffMember("admin");
  const owner = await t.signIn("Many papers");
  const documentId = await make.document(owner, "identity");
  await owner.post("/me/verifications", { kind: "identity", documentId });
  const access = { subjectType: "document", subjectId: documentId, reason: "Looking again at it" };
  for (let i = 0; i < 23; i++) expect((await curious.post("/staff/access", access)).status).toBe(201);
  const count = async (text: string, id: string) => (await t.owner.query(text, [id])).rows[0].n;
  expect(
    await count(
      "select count(*)::int as n from security_event where kind = 'many_openings' and account_id = $1",
      curious.id,
    ),
  ).toBe(1);
  expect(
    await count(
      "select count(*)::int as n from notification where template = 'many_openings' and channel = 'site' and account_id = $1",
      admin.id,
    ),
  ).toBe(1);
});

test("figures need the secret and name routes, not addresses", async () => {
  const ask = (authorization?: string) =>
    t.app.inject({ url: "/metrics", ...(authorization && { headers: { authorization } }) });
  expect((await ask()).statusCode).toBe(404);
  expect((await ask("Bearer wrong")).statusCode).toBe(404);
  await t.client().get(`/properties/${crypto.randomUUID()}`);
  const reply = await ask(`Bearer ${env.METRICS_TOKEN}`);
  expect(reply.statusCode).toBe(200);
  expect(reply.body).toContain('request_seconds_count{method="GET",route="/v1/properties/:id",status="404"}');
  expect(reply.body).toMatch(/site_jobs_waiting \d+/);
  expect(reply.body).toMatch(/site_orders_late \d+/);
});
