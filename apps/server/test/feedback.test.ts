import { afterAll, beforeAll, expect, test } from "vitest";
import { startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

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

test("anybody tells what they think, staff answer once, and five a day are enough", async () => {
  const visitor = t.client();
  const word = { rating: 2, body: "The map is slow on my phone.", page: "/hi/search" };
  expect((await visitor.post("/feedback", word)).status).toBe(201);
  expect((await visitor.post("/feedback", { ...word, rating: 6 })).status).toBe(400);
  // What stands behind the question mark can be a search, so it is not taken.
  expect((await visitor.post("/feedback", { ...word, page: "/hi/search?words=secret" })).status).toBe(400);
  const person = await t.signIn("Has a wish");
  for (let i = 0; i < 5; i++) expect((await person.post("/feedback", { rating: 5 })).status).toBe(201);
  expect((await person.post("/feedback", { rating: 5 })).status).toBe(429);

  const support = await make.staffMember("support");
  const list = async () => (await support.get("/staff/queues/feedback")).body.items;
  const waiting = (await list()).find((one: { rating: number }) => one.rating === 2);
  expect(waiting).toMatchObject({ body: word.body, page: word.page, person: null });
  const decision = { state: "planned", reason: "Part of the work on speed" };
  expect((await person.post(`/staff/feedback/${waiting.id}/decision`, decision)).status).toBe(403);
  expect((await support.post(`/staff/feedback/${waiting.id}/decision`, decision)).status).toBe(200);
  expect((await support.post(`/staff/feedback/${waiting.id}/decision`, decision)).body.code).toBe("WRONG_STEP");
  expect((await list()).every((one: { rating: number }) => one.rating === 5)).toBe(true);
});

test("one press ends every other device and keeps this one", async () => {
  const here = await t.signIn("Lost a phone");
  await t.owner.query(
    `insert into session (account_id, token_hash, expires_at)
     select $1, sha256(g::text::bytea), now() + interval '9 days' from generate_series(1, 2) g`,
    [here.id],
  );
  expect((await here.get("/auth/sessions")).body.items).toHaveLength(3);
  expect((await here.delete("/auth/sessions")).body).toEqual({ ended: 2 });
  const left = (await here.get("/auth/sessions")).body.items;
  expect(left).toHaveLength(1);
  expect(left[0].current).toBe(true);
});
