import { afterAll, beforeAll, expect, test } from "vitest";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let seller: Client;
let offerId: string;

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  seller = await t.signIn("Chat Seller");
  ({ offerId } = await make.live(seller));
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const text = (body: string, id = crypto.randomUUID()) => ({ id, body });
const start = async (buyer: Client, body = "Is it still available?", offer = offerId) => {
  const reply = await buyer.post(`/offers/${offer}/conversations`, { message: text(body) });
  expect(reply.status).toBe(201);
  return reply.body.id as string;
};

test("a visit exists only after the other side accepts, and can be shared safely", async () => {
  const buyer = await t.signIn("Visitor Kumar");
  const id = await start(buyer);
  const startsAt = new Date(Date.now() + 7_200_000).toISOString();
  const visit = (await buyer.post(`/conversations/${id}/visits`, { startsAt })).body;
  expect((await buyer.post(`/visits/${visit.id}/confirm`)).body.code).toBe("WRONG_STEP");
  expect((await seller.post(`/visits/${visit.id}/confirm`)).body.code).toBe("IDENTITY_NEEDED");
  await make.verify(buyer);
  expect((await buyer.post(`/visits/${visit.id}/share`)).body.code).toBe("WRONG_STEP");
  expect((await seller.post(`/visits/${visit.id}/confirm`)).body.status).toBe("confirmed");

  const { token } = (await seller.post(`/visits/${visit.id}/share`)).body;
  const shared = (await t.client().get(`/shared-visits/${token}`)).body;
  expect(shared).toMatchObject({ firstName: "Visitor", status: "confirmed" });
  expect(JSON.stringify(shared)).not.toContain("Kumar");
  expect((await t.client().get("/shared-visits/wrong")).status).toBe(404);

  const moved = new Date(Date.now() + 10_800_000).toISOString();
  expect((await buyer.post(`/visits/${visit.id}/change`, { startsAt: moved })).body.status).toBe("proposed");
  expect((await t.client().get(`/shared-visits/${token}`)).status).toBe(404);
  await seller.post(`/visits/${visit.id}/confirm`);

  const review = { rating: 5, body: "Honest and on time." };
  expect((await buyer.post(`/visits/${visit.id}/review`, review)).body.code).toBe("WRONG_STEP");
  expect((await buyer.post(`/visits/${visit.id}/complete`)).body.code).toBe("WRONG_STEP");
  await t.owner.query("update visit set starts_at = now() - interval '1 hour' where id = $1", [visit.id]);
  expect((await buyer.post(`/visits/${visit.id}/complete`)).body.status).toBe("completed");
  const written = await buyer.post(`/visits/${visit.id}/review`, review);
  expect(written.status).toBe(201);
  expect((await buyer.post(`/visits/${visit.id}/review`, review)).body.code).toBe("WRONG_STEP");
  expect((await seller.post(`/reviews/${written.body.id}/reply`, { reply: "Thank you" })).status).toBe(200);
  expect((await seller.post(`/reviews/${written.body.id}/reply`, { reply: "More" })).status).toBe(409);
  expect((await t.client().get(`/sellers/${seller.id}`)).body.reviews[0]).toMatchObject({
    author: "Visitor",
    rating: 5,
  });
});
