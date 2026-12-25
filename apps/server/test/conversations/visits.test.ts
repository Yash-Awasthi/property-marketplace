import { afterAll, beforeAll, expect, test } from "vitest";
import * as clock from "../../src/clock.ts";
import { settings } from "../../src/settings.ts";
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
const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
const begin = (visitId: string) =>
  t.owner.query("update visit set starts_at = now() - interval '1 minute' where id = $1", [visitId]);
const statusOf = async (visitId: string) =>
  (await t.owner.query("select status from visit where id = $1", [visitId])).rows[0].status as string;
const notices = async (who: Client, template: string) =>
  (
    await t.owner.query(
      "select count(*)::int as count from notification where account_id = $1 and template = $2 and channel = 'site'",
      [who.id, template],
    )
  ).rows[0].count as number;

/** A buyer with a confirmed visit. The other side of it is the seller of the file. */
const agreed = async (name: string) => {
  const buyer = await t.signIn(name);
  await make.verify(buyer);
  const chat = await start(buyer);
  const made = await buyer.post(`/conversations/${chat}/visits`, { startsAt: inHours(2) });
  expect((await seller.post(`/visits/${made.body.id}/confirm`)).body.status).toBe("confirmed");
  return { buyer, chat, id: made.body.id as string };
};
const review = { rating: 5, body: "Honest and on time." };

test("a visit exists only after the other side accepts, and can be shared safely", async () => {
  const buyer = await t.signIn("Visitor Kumar");
  const id = await start(buyer);
  const visit = (await buyer.post(`/conversations/${id}/visits`, { startsAt: inHours(2) })).body;
  expect((await buyer.post(`/visits/${visit.id}/confirm`)).body.code).toBe("WRONG_STEP");
  const identity = (interval: string) =>
    t.owner.query(
      "update verification set expires_at = now() + $2::interval where account_id = $1 and kind = 'identity'",
      [seller.id, interval],
    );
  await identity("-1 day");
  expect((await seller.post(`/visits/${visit.id}/confirm`)).body.code).toBe("IDENTITY_NEEDED");
  await identity("1 year");
  expect((await buyer.post(`/visits/${visit.id}/share`)).body.code).toBe("WRONG_STEP");
  expect((await seller.post(`/visits/${visit.id}/confirm`)).body.status).toBe("confirmed");

  const { token } = (await seller.post(`/visits/${visit.id}/share`)).body;
  const shared = (await t.client().get(`/shared-visits/${token}`)).body;
  expect(shared).toMatchObject({ firstName: "Visitor", status: "confirmed" });
  expect(JSON.stringify(shared)).not.toContain("Kumar");
  expect((await t.client().get("/shared-visits/wrong")).status).toBe(404);

  expect((await buyer.post(`/visits/${visit.id}/change`, { startsAt: inHours(3) })).body.status).toBe("proposed");
  expect((await t.client().get(`/shared-visits/${token}`)).status).toBe(404);
  await seller.post(`/visits/${visit.id}/confirm`);

  expect((await buyer.post(`/visits/${visit.id}/review`, review)).body.code).toBe("WRONG_STEP");
  expect((await buyer.post(`/visits/${visit.id}/complete`)).body.code).toBe("WRONG_STEP");
  await begin(visit.id);
  expect((await buyer.post(`/visits/${visit.id}/complete`)).body.status).toBe("confirmed");
  expect((await seller.post(`/visits/${visit.id}/complete`)).body.status).toBe("completed");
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

test.each([
  ["complete", "complete", "completed", "visit_completed"],
  ["no-show", "no-show", "no_show", "visit_no_show"],
  ["complete", "no-show", "disputed", "visit_disputed"],
  ["no-show", "complete", "disputed", "visit_disputed"],
])("the buyer says %s and the seller %s: %s", async (first, second, status, template) => {
  const { buyer, id } = await agreed(`Answers ${first} ${second}`);
  await begin(id);
  const one = (await buyer.post(`/visits/${id}/${first}`)).body;
  expect(one).toMatchObject({ status: "confirmed", buyerSaid: first === "complete" ? "yes" : "no", sellerSaid: null });
  expect((await buyer.post(`/visits/${id}/${second}`)).body.code).toBe("WRONG_STEP");
  expect((await buyer.post(`/visits/${id}/review`, review)).body.code).toBe("WRONG_STEP");
  expect((await seller.post(`/visits/${id}/${second}`)).body.status).toBe(status);
  expect(await notices(buyer, template)).toBe(1);
  expect((await buyer.post(`/visits/${id}/review`, review)).status).toBe(status === "completed" ? 201 : 409);
});

test.each([
  ["complete", "completed"],
  ["no-show", "no_show"],
])("%s with no objection for 72 hours gives %s", async (action, status) => {
  const { buyer, id } = await agreed(`Alone ${action}`);
  await begin(id);
  await buyer.post(`/visits/${id}/${action}`);
  const said = (hours: number) =>
    t.owner.query("update visit set said_at = now() - make_interval(hours => $2) where id = $1", [id, hours]);
  await said(71);
  await clock.remindVisits(make.worker);
  expect(await statusOf(id)).toBe("confirmed");
  await said(73);
  expect((await seller.post(`/visits/${id}/no-show`)).body.code).toBe("WRONG_STEP");
  await clock.remindVisits(make.worker);
  expect(await statusOf(id)).toBe(status);
  expect(await notices(buyer, `visit_${status}`)).toBe(1);
});

test("nothing can be moved one minute after the start", async () => {
  const { buyer, chat, id } = await agreed("Too late");
  await begin(id);
  const moved = await seller.post(`/visits/${id}/change`, { startsAt: inHours(5) });
  expect(moved.body.code).toBe("VISIT_STARTED");
  expect((await buyer.post(`/visits/${id}/cancel`)).body.code).toBe("VISIT_STARTED");
  // The next visit can be planned while this one waits for its answers.
  expect((await buyer.post(`/conversations/${chat}/visits`, { startsAt: inHours(30) })).status).toBe(201);
});

test("one open proposal for each chat, ten a day, and one notice for a group of changes", async () => {
  const other = await t.signIn("Flooded Seller");
  const { offerId: offer } = await make.live(other);
  const buyer = await t.signIn("Flooding Buyer");
  const chat = await start(buyer, "When can I see it?", offer);
  const made = await buyer.post(`/conversations/${chat}/visits`, { startsAt: inHours(2) });
  expect(made.status).toBe(201);
  expect((await buyer.post(`/conversations/${chat}/visits`, { startsAt: inHours(3) })).body.code).toBe("WRONG_STEP");
  // Two proposals so far, so eight changes reach the limit.
  for (let hour = 4; hour < 12; hour++) {
    expect((await buyer.post(`/visits/${made.body.id}/change`, { startsAt: inHours(hour) })).status).toBe(200);
  }
  expect((await buyer.post(`/visits/${made.body.id}/change`, { startsAt: inHours(20) })).status).toBe(429);
  expect(await notices(other, "visit_proposed")).toBe(1);
});

test("reviews and replies pass the word check, and a hidden one leaves the average", async () => {
  const other = await t.signIn("Rated Seller");
  const { offerId: offer, propertyId } = await make.live(other);
  const write = async (name: string, rating: number) => {
    const buyer = await t.signIn(name);
    await make.verify(buyer);
    const chat = await start(buyer, "May I see it?", offer);
    const visit = (await buyer.post(`/conversations/${chat}/visits`, { startsAt: inHours(2) })).body;
    await other.post(`/visits/${visit.id}/confirm`);
    await begin(visit.id);
    await buyer.post(`/visits/${visit.id}/complete`);
    await other.post(`/visits/${visit.id}/complete`);
    const bad = { rating, body: "Call me on 98765 43210 for details." };
    expect((await buyer.post(`/visits/${visit.id}/review`, bad)).status).toBe(400);
    const written = await buyer.post(`/visits/${visit.id}/review`, { rating, body: review.body });
    expect(written.status).toBe(201);
    return { buyer, id: written.body.id as string };
  };
  const good = await write("Happy Buyer", 5);
  const poor = await write("Unhappy Buyer", 1);
  const page = async () => (await t.client().get(`/sellers/${other.id}`)).body;
  expect((await page()).rating).toEqual({ average: 3, count: 2 });

  const reply = { reply: "Write to me at seller@example.com" };
  expect((await other.post(`/reviews/${good.id}/reply`, reply)).status).toBe(400);
  await other.post(`/reviews/${good.id}/reply`, { reply: "Thank you" });
  await t.owner.query("update review set reply_hidden_at = now(), reply_hidden_reason = 'abuse' where id = $1", [
    good.id,
  ]);
  await t.owner.query("update review set hidden_at = now(), hidden_reason = 'abuse' where id = $1", [poor.id]);

  const shown = await page();
  expect(shown.rating).toEqual({ average: 5, count: 1 });
  expect(shown.reviews).toHaveLength(1);
  expect(shown.reviews[0].reply).toBeNull();
  const sellers = (await t.client().get(`/properties/${propertyId}/sellers`)).body.items;
  expect(sellers[0].reviews).toMatchObject({ average: 5, count: 1 });
  expect((await poor.buyer.get("/me/reviews")).body.written[0].hiddenReason).toBe("abuse");
  expect((await other.post(`/reviews/${poor.id}/reply`, { reply: "Not true" })).status).toBe(409);
});

test("different answers go to staff, who decide", async () => {
  const { buyer, id } = await agreed("Disputing Buyer");
  await begin(id);
  await buyer.post(`/visits/${id}/complete`);
  await seller.post(`/visits/${id}/no-show`);
  const [reviewer] = await make.reviewers();
  expect((await buyer.get("/staff/visits")).status).toBe(403);
  const waiting = (await reviewer.get("/staff/visits")).body.items.find((item: { id: string }) => item.id === id);
  expect(waiting).toMatchObject({ buyer: { id: buyer.id }, seller: { id: seller.id }, buyerSaid: "yes" });
  const decision = { result: "completed", reason: "The messages show that they met" };
  expect((await reviewer.post(`/staff/visits/${id}/decision`, decision)).body.status).toBe("completed");
  expect((await reviewer.post(`/staff/visits/${id}/decision`, decision)).body.code).toBe("WRONG_STEP");
  expect((await buyer.post(`/visits/${id}/review`, review)).status).toBe(201);
});

test("the seller page shows beside each offer only the badges of its role", async () => {
  const both = await t.signIn("Owner and broker");
  await make.live(both);
  await make.live(both, { role: "broker" });
  const page = (await t.client().get(`/sellers/${both.id}`)).body;
  const kinds = (role: string) =>
    page.offers
      .find((offer: { sellerRole: string }) => offer.sellerRole === role)
      .checks.map((check: { kind: string }) => check.kind);
  expect(kinds("owner")).toEqual(["identity"]);
  expect(kinds("broker")).toEqual(["identity", "rera_agent"]);
  expect(JSON.stringify(page)).not.toContain("TEST-0001");
});

test("a block cancels the visits to come, and the blocked person can move none", async () => {
  const { buyer, chat, id } = await agreed("Blocking Buyer");
  const { token } = (await buyer.post(`/visits/${id}/share`)).body;
  const told = await notices(seller, "visit_cancelled");
  expect((await buyer.put(`/me/blocks/${seller.id}`)).status).toBe(204);
  expect(await statusOf(id)).toBe("cancelled");
  expect(await notices(seller, "visit_cancelled")).toBe(told + 1);
  expect((await t.client().get(`/shared-visits/${token}`)).status).toBe(404);
  expect((await seller.post(`/conversations/${chat}/visits`, { startsAt: inHours(5) })).body.code).toBe("BLOCKED");

  // As a visit that was moved at the moment of the block.
  await t.owner.query("update visit set status = 'confirmed' where id = $1", [id]);
  for (const who of [seller, buyer]) {
    expect((await who.post(`/visits/${id}/change`, { startsAt: inHours(5) })).body.code).toBe("BLOCKED");
  }
  expect((await seller.post(`/visits/${id}/cancel`)).status).toBe(200);
});

test("a block leaves visits that have begun and those with other people", async () => {
  const begun = await agreed("Met already");
  const other = await agreed("Somebody else");
  await begin(begun.id);
  await seller.put(`/me/blocks/${begun.buyer.id}`);
  expect(await statusOf(begun.id)).toBe("confirmed");
  expect(await statusOf(other.id)).toBe("confirmed");
});

test("a visit cannot be moved in a chat that is over", async () => {
  const other = await t.signIn("Closing Seller");
  const { offerId: offer } = await make.live(other);
  const buyer = await t.signIn("Late mover");
  const chat = await start(buyer, "May I come?", offer);
  const visit = (await buyer.post(`/conversations/${chat}/visits`, { startsAt: inHours(2) })).body;
  await t.owner.query("update offer set status = 'closed', closed_reason = 'sold' where id = $1", [offer]);
  await t.owner.query("update conversation set last_message_at = now() - interval '1 year' where id = $1", [chat]);
  expect((await buyer.get(`/conversations/${chat}`)).body.closedAt).not.toBeNull();
  expect((await buyer.post(`/visits/${visit.id}/change`, { startsAt: inHours(5) })).body.code).toBe("WRONG_STEP");
});

test("the flat number is hidden again a while after the visit, whether or not anybody answered", async () => {
  const { buyer, chat, id } = await agreed("Door number");
  await t.owner.query(
    "update property set private_unit = 'B-204' where id = (select property_id from offer where id = $1)",
    [offerId],
  );
  const door = async (status: string, days: number) => {
    await t.owner.query("update visit set status = $2, starts_at = now() - make_interval(days => $3) where id = $1", [
      id,
      status,
      days,
    ]);
    return (await buyer.get(`/conversations/${chat}`)).body.privateUnit;
  };
  for (const status of ["confirmed", "completed"]) {
    expect(await door(status, -1)).toBe("B-204");
    expect(await door(status, settings.visits.doorNumberDays - 1)).toBe("B-204");
    expect(await door(status, settings.visits.doorNumberDays + 1)).toBeNull();
  }
  expect(await door("proposed", 0)).toBeNull();
});
