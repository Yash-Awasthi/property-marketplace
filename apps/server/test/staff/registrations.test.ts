import { afterAll, beforeAll, expect, test } from "vitest";
import { settings } from "../../src/settings.ts";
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
const sql = async (text: string, values: unknown[] = []) => (await t.owner.query(text, values)).rows;

test("a registration that open listings rest on is looked at again after its days", async () => {
  const broker = await t.signIn("Registered broker");
  const { offerId, propertyId } = await make.live(broker, { role: "broker" });
  const idle = await t.signIn("Broker without listings");
  await make.verify(idle, "rera_agent", "TEST-0002");
  const [reviewer] = await make.reviewers();
  const waiting = async (): Promise<{ id: string; accountId: string; reference: string }[]> =>
    (await reviewer.get("/staff/queues/registrations")).body.items;
  const [{ id }] = await sql("select id from verification where account_id = $1 and kind = 'rera_agent'", [broker.id]);
  const decide = (which: string, result: string) =>
    reviewer.post(`/staff/registrations/${which}/decision`, { result, reason: "Looked in the register" });
  const older = () =>
    sql(
      `update verification set checked_at = checked_at - make_interval(days => $1),
         looked_again_at = looked_again_at - make_interval(days => $1)`,
      [settings.registrationDays + 1],
    );

  expect(await waiting()).toEqual([]);
  await older();
  expect(await waiting()).toEqual([expect.objectContaining({ id, accountId: broker.id, reference: "TEST-0001" })]);

  expect((await decide(id, "passed")).body).toEqual({ result: "passed" });
  expect(await waiting()).toEqual([]);
  const { checks } = (await t.client().get(`/properties/${propertyId}`)).body.sellers[0];
  const shown = checks.find((check: { kind: string }) => check.kind === "rera_agent").checkedAt;
  expect(Date.now() - new Date(shown).getTime()).toBeLessThan(60_000);

  await older();
  expect((await waiting()).map((row) => row.id)).toEqual([id]);
  expect((await decide(id, "failed")).body).toEqual({ result: "revoked" });
  expect(await make.statusOf(offerId)).toBe("checking");
  expect(await waiting()).toEqual([]);
  expect((await decide(id, "passed")).body.code).toBe("WRONG_STEP");
});

test("only a reviewer decides, about a registration, and never about their own", async () => {
  const [reviewer] = await make.reviewers();
  const member = await t.signIn("Member");
  await make.verify(member);
  const [identity] = await sql("select id from verification where account_id = $1", [member.id]);
  const path = `/staff/registrations/${identity.id}/decision`;
  const body = { result: "passed", reason: "Looked in the register" };
  expect((await member.post(path, body)).status).toBe(403);
  expect((await reviewer.post(path, body)).body.code).toBe("WRONG_STEP");
  expect((await reviewer.post(`/staff/registrations/${crypto.randomUUID()}/decision`, body)).status).toBe(404);
  const [own] = await sql(
    `insert into verification (account_id, kind, reference, provider, result, checked_at)
     values ($1, 'rera_agent', 'OWN-1', 'staff', 'passed', now()) returning id`,
    [reviewer.id],
  );
  expect((await reviewer.post(`/staff/registrations/${own.id}/decision`, body)).status).toBe(403);
});
