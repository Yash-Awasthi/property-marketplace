import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { env } from "../../src/env.ts";
import { newPhone, startTest, type Test } from "../help.ts";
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

const eventsOf = async (id: string) =>
  (
    await t.owner.query("select kind, address, device, details from security_event where account_id = $1 order by id", [
      id,
    ])
  ).rows;

test("refusing marketing leaves the account working, and each choice is recorded", async () => {
  const person = await t.signIn("Consent");
  await person.post("/me/consents", { purpose: "marketing", given: true });
  await person.post("/me/consents", { purpose: "marketing", given: false });
  const { items } = (await person.get("/me/consents")).body;
  expect(items.find((item: { purpose: string }) => item.purpose === "marketing").given).toBe(false);
  expect(items.find((item: { purpose: string }) => item.purpose === "service").given).toBe(true);
  const { rowCount } = await t.owner.query("select 1 from consent where account_id = $1", [person.id]);
  expect(rowCount).toBe(3);
});

test("repeating a request with the same key changes nothing twice", async () => {
  const person = await t.signIn("Retry");
  const headers = { "idempotency-key": crypto.randomUUID() };
  const body = { kind: "download" };
  const replies = await Promise.all([1, 2, 3].map(() => person.post("/me/data-requests", body, headers)));
  expect(new Set(replies.map((reply) => reply.body.id)).size).toBe(1);
  const reused = await person.post("/me/data-requests", { kind: "nominate" }, headers);
  expect(reused.body.code).toBe("KEY_REUSED");
});

test("deleting an account signs it out, and the person can download first", async () => {
  const person = await t.signIn("Leaving");
  const copy = await person.get("/me/data");
  expect(copy.body.account.phone).toBe(person.phone);
  expect((await person.post("/me/data-requests", { kind: "delete" })).status).toBe(201);
  expect((await person.get("/me")).status).toBe(401);
});

test("the API's database role cannot read contacts, only match or show one's own", async () => {
  const person = await t.signIn("Private number");
  const api = new pg.Client({ connectionString: env.DATABASE_URL });
  await api.connect();
  try {
    for (const column of ["phone_encrypted", "email_encrypted", "phone_hash", "email_hash", "*"]) {
      await expect(api.query(`select ${column} from account limit 1`), column).rejects.toThrow("permission denied");
    }
    expect((await api.query("select * from own_contact()")).rows).toEqual([]);
    await api.query("begin");
    await api.query("select set_config('app.account_id', $1, true)", [person.id]);
    expect((await api.query("select phone is not null as found from own_contact()")).rows).toEqual([{ found: true }]);
    await api.query("rollback");
    expect((await api.query("select * from legal_order")).rows).toEqual([]);
    expect((await api.query("select * from security_event")).rows).toEqual([]);
    await expect(api.query("select * from nominee_of($1)", [person.id])).resolves.toMatchObject({ rows: [] });
    await expect(api.query("delete from security_event")).rejects.toThrow("permission denied");
  } finally {
    await api.end();
  }
});

test("a nominee is private, and support reads it only with a reason", async () => {
  const phone = newPhone();
  const person = await t.signIn("Plans ahead", phone);
  expect((await person.get("/me/nominee")).body).toEqual({ nominee: null });
  expect((await person.put("/me/nominee", { name: "Me", relation: "Self", contact: phone })).status).toBe(400);
  const nominee = { name: "Asha", relation: "Sister", contact: "+919222222222" };
  await person.put("/me/nominee", { ...nominee, name: "Asha Devi" });
  expect((await person.put("/me/nominee", nominee)).status).toBe(200);
  expect((await person.get("/me/nominee")).body.nominee).toMatchObject(nominee);
  const { rows } = await t.owner.query("select contact_encrypted from nominee where account_id = $1", [person.id]);
  expect(rows[0].contact_encrypted.toString("latin1")).not.toContain("9222222222");

  const [reviewer] = await make.reviewers();
  const support = await t.signIn("Support");
  await t.makeStaff(support.id, "support");
  const ask = { reason: "Death certificate received" };
  expect((await reviewer.post(`/staff/accounts/${person.id}/nominee`, ask)).status).toBe(403);
  expect((await support.post(`/staff/accounts/${person.id}/nominee`, {})).status).toBe(400);
  expect((await support.post(`/staff/accounts/${person.id}/nominee`, ask)).body).toMatchObject(nominee);
  expect((await person.delete("/me/nominee")).status).toBe(204);
  expect((await person.get("/me/nominee")).body).toEqual({ nominee: null });
});

test("the download holds every kind of record and nobody else's", async () => {
  const seller = await t.signIn("Download seller");
  const buyer = await t.signIn("Download buyer");
  const { offerId } = await make.live(seller);
  await buyer.post(`/offers/${offerId}/conversations`, { message: { id: crypto.randomUUID(), body: "Hello there" } });
  await seller.put("/me/nominee", { name: "Asha", relation: "Sister", contact: "asha@example.test" });
  await buyer.post("/complaints", {
    category: "wrong_details",
    subjectType: "offer",
    subjectId: offerId,
    description: "The area is wrong",
  });
  const { body } = await seller.get("/me/data");
  expect(body.account.phone).toBe(seller.phone);
  expect(body.nominee).toMatchObject({ contact: "asha@example.test" });
  expect(body.chats).toHaveLength(1);
  expect(body.papers.length).toBeGreaterThan(1);
  expect(body.checks).toEqual([expect.objectContaining({ kind: "identity", result: "passed" })]);
  expect(body.messages).toEqual([expect.objectContaining({ body: "Hello there", mine: false })]);
  expect(body.complaints).toEqual([]);
  for (const part of ["visits", "calls", "reviews", "sessions", "noticeChoices", "blocks", "payments", "referrals"]) {
    expect(body, part).toHaveProperty(part);
  }
  expect((await buyer.get("/me/data")).body.complaints).toHaveLength(1);
  expect((await eventsOf(seller.id)).at(-1).kind).toBe("data_downloaded");
});
