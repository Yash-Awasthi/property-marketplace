import { afterAll, beforeAll, expect, test } from "vitest";
import { type Client, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let support: Client;
let other: Client;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  support = await make.staffMember("support", "Care One");
  other = await make.staffMember("support", "Care Two");
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

/** So many days from now, at an hour in India. */
function at(days: number, hour: number) {
  const day = new Date(Date.now() + days * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return `${day}T${String(hour).padStart(2, "0")}:00:00+05:30`;
}
const question = { kind: "write", topic: "payment", subject: "Refund of a plan", body: "I paid twice." };
const call = (more: object = {}) => ({
  kind: "call",
  topic: "listing",
  subject: "Help with photos",
  callAt: at(2, 11),
  ...more,
});
const caseOf = async (number: number) =>
  ((await support.get("/staff/queues/care")).body.items as { number: number; id: string }[]).find(
    (row) => row.number === number,
  );
const notices = async (who: Client) =>
  (await who.get("/me/notifications")).body.items.map((item: { template: string }) => item.template) as string[];

test("a question is answered, asked further and closed", async () => {
  const buyer = await t.signIn("Buyer with a question");
  const { number } = (await buyer.post("/me/care", question)).body;
  const row = (await caseOf(number))!;
  expect((await support.get(`/staff/care/${row.id}`)).body.messages).toMatchObject([{ body: "I paid twice." }]);
  expect((await support.post(`/staff/care/${row.id}/answer`, { body: "We send it back today." })).body.state).toBe(
    "answered",
  );
  expect(await notices(buyer)).toContain("care_answered");
  expect(await caseOf(number)).toBeUndefined();

  expect((await buyer.post(`/me/care/${number}/messages`, { body: "It has not come." })).body.state).toBe("open");
  expect(await caseOf(number)).toBeDefined();
  const read = (await buyer.get(`/me/care/${number}`)).body;
  expect(read.messages.map((one: { fromStaff: boolean }) => one.fromStaff)).toEqual([false, true, false]);
  expect(read).not.toHaveProperty("accountId");

  expect((await buyer.post(`/me/care/${number}/close`)).body.state).toBe("closed");
  expect((await buyer.post(`/me/care/${number}/messages`, { body: "More" })).body.code).toBe("WRONG_STEP");
  expect((await support.post(`/staff/care/${row.id}/answer`, { body: "Late" })).body.code).toBe("WRONG_STEP");
});

test("nobody reads the question of another, and staff never answer their own", async () => {
  const buyer = await t.signIn("Private question");
  const { number } = (await buyer.post("/me/care", question)).body;
  const stranger = await t.signIn("Stranger to care");
  expect((await stranger.get(`/me/care/${number}`)).status).toBe(404);
  expect((await stranger.post(`/me/care/${number}/close`)).status).toBe(404);
  const row = (await caseOf(number))!;
  expect((await buyer.get(`/staff/care/${row.id}`)).status).toBe(403);

  const own = (await support.post("/me/care", question)).body.number;
  const ownCase = (await caseOf(own))!;
  expect((await support.post(`/staff/care/${ownCase.id}/answer`, { body: "Yes" })).status).toBe(403);
  expect((await other.post(`/staff/care/${ownCase.id}/answer`, { body: "Yes" })).status).toBe(200);
});

test("only an owner asks for a call, at an hour when somebody calls, and one at a time", async () => {
  const buyer = await t.signIn("Buyer who wants a call");
  expect((await buyer.get("/me/care")).body.mayCall).toBe(false);
  expect((await buyer.post("/me/care", call())).status).toBe(403);

  const owner = await t.signIn("Owner who wants a call");
  await owner.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
  });
  expect((await owner.get("/me/care")).body.mayCall).toBe(true);
  const code = async (callAt: string) => (await owner.post("/me/care", call({ callAt }))).body.problems.callAt.code;
  expect(await code(at(2, 7))).toBe("call_hours");
  expect(await code(at(2, 21))).toBe("call_hours");
  expect(await code(at(-1, 11))).toBe("time_past");
  expect(await code(at(9, 11))).toBe("time_soon");
  const first = await t.signIn("Other owner");
  await first.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
  });
  const { number } = (await first.post("/me/care", call())).body;
  const twice = await first.post("/me/care", call());
  expect(twice.body).toMatchObject({ code: "CALL_WAITS", number });
});

test("the number is seen only by the one who took the call, and each look is recorded", async () => {
  const owner = await t.signIn("Called owner");
  await owner.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
  });
  const { number } = (await owner.post("/me/care", call())).body;
  const { id } = (await caseOf(number))!;
  expect(JSON.stringify(await caseOf(number))).not.toContain(owner.phone.slice(-10));
  expect((await support.post(`/staff/care/${id}/number`)).body.code).toBe("WRONG_STEP");
  await support.post(`/staff/queues/care/${id}/claim`);
  expect((await other.post(`/staff/care/${id}/number`)).body.code).toBe("CLAIMED");
  expect((await support.post(`/staff/care/${id}/called`, { reached: true, reason: "Talked" })).body.code).toBe(
    "WRONG_STEP",
  );
  expect((await support.post(`/staff/care/${id}/number`)).body.phone).toContain(owner.phone.slice(-10));
  const { rows } = await t.owner.query("select 1 from audit_event where action = 'care.number' and subject_id = $1", [
    owner.id,
  ]);
  expect(rows).toHaveLength(1);
  expect((await support.post(`/staff/care/${id}/called`, { reached: false, reason: "No answer" })).body.state).toBe(
    "closed",
  );
  expect(await notices(owner)).toContain("care_missed");
  expect((await owner.post("/me/care", call())).status).toBe(201);
});

test("a complaint about somebody becomes a report with its deadline", async () => {
  const buyer = await t.signIn("Buyer with a complaint");
  const { number } = (await buyer.post("/me/care", { ...question, topic: "other", body: "He took my token money." }))
    .body;
  const { id } = (await caseOf(number))!;
  const moved = await support.post(`/staff/care/${id}/report`, { category: "fraud", reason: "Money was taken" });
  const reports = (await buyer.get("/me/complaints")).body.items;
  expect(reports).toMatchObject([{ number: moved.body.number, category: "fraud" }]);
  expect((await buyer.get(`/me/care/${number}`)).body.state).toBe("closed");
});
