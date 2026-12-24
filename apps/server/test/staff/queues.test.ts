import { afterAll, beforeAll, expect, test } from "vitest";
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

test("reviewers cannot decide about themselves", async () => {
  const [, two] = await make.reviewers();
  const made = await two.post("/me/verifications", {
    kind: "identity",
    documentId: await make.document(two, "identity"),
  });
  const decision = await two.post(`/staff/verifications/${made.body.id}/decision`, {
    result: "passed",
    reason: "It is me",
  });
  expect(decision.status).toBe(403);
});
