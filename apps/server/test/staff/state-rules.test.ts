import { afterAll, beforeAll, expect, test } from "vitest";
import { startTest, type Test } from "../help.ts";

let t: Test;
beforeAll(async () => {
  t = await startTest();
});
afterAll(() => t.stop());

test("state rules change as new versions with a source and start date", async () => {
  const admin = await t.signIn("Admin");
  await t.makeStaff(admin.id, "admin");
  const { items } = (await admin.get("/staff/state-rules")).body;
  const rule = {
    stateCode: "OD",
    openToPublic: true,
    rules: items[0].rules,
    sources: [{ title: "Gazette", url: "https://example.in/act", checkedOn: "2026-12-01" }],
    reviewedBy: "A lawyer",
    effectiveFrom: "2026-01-01",
    reason: "First rules",
  };
  expect((await admin.post("/staff/state-rules", { ...rule, sources: [] })).status).toBe(400);
  expect((await admin.post("/staff/state-rules", rule)).body.version).toBe(1);
  expect((await admin.post("/staff/state-rules", { ...rule, effectiveFrom: "2099-01-01" })).body.version).toBe(2);
  const states = (await t.client().get("/states")).body.items;
  expect(states.find((state: { stateCode: string }) => state.stateCode === "OD").version).toBe(1);
  expect((await admin.get("/staff/audit?action=state_rules")).body.items).toHaveLength(2);
});
