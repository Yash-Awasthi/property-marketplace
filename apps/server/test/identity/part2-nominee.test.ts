import { afterAll, beforeAll, expect, test } from "vitest";
import { startTest, type Test } from "../help.ts";

let t: Test;
beforeAll(async () => {
  t = await startTest();
});
afterAll(() => t.stop());

test("the contact of a nominee is kept only encrypted, also when a request is repeated", async () => {
  const person = await t.signIn("Names somebody");
  const nominee = { name: "Asha", relation: "Sister", contact: "asha.kept@example.test" };
  const key = { "idempotency-key": crypto.randomUUID() };
  const first = await person.put("/me/nominee", nominee, key);
  expect(first).toMatchObject({ status: 200, body: nominee });
  expect((await person.put("/me/nominee", nominee, key)).body).toEqual(first.body);
  expect((await person.put("/me/nominee", { ...nominee, name: "Other" }, key)).body.code).toBe("KEY_REUSED");
  const { rows } = await t.owner.query("select response::text as response from request_key where account_id = $1", [
    person.id,
  ]);
  expect(rows.length).toBeGreaterThan(0);
  expect(JSON.stringify(rows)).not.toContain("asha.kept");
  expect((await person.get("/me/nominee")).body.nominee).toMatchObject(nominee);
});
