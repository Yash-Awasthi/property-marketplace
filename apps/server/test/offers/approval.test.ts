import { afterAll, beforeAll, expect, test } from "vitest";
import { measureApprovals } from "../../src/clock/approval-time.ts";
import { measureBudgets } from "../../src/clock/budgets.ts";
import { askAboutDeals } from "../../src/clock/deals.ts";
import { buildSearch } from "../../src/clock/search-row.ts";
import { evaluateOffer } from "../../src/publishing.ts";
import { switches } from "../../src/settings.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let reviewer: Client;
beforeAll(async () => {
  switches.approval = true;
  t = await startTest();
  make = maker(t);
  [reviewer] = await make.reviewers();
});
afterAll(async () => {
  switches.approval = false;
  await make.stop();
  await t.stop();
});

const sql = (text: string, values: unknown[] = []) => t.owner.query(text, values);
const queue = async (name: string) =>
  (await reviewer.get(`/staff/queues/${name}?limit=200`)).body.items as {
    id: string;
    offerId: string;
    reason: string;
  }[];
const inQueue = async (name: string, offerId: string) => (await queue(name)).find((row) => row.offerId === offerId);
const approvalOf = async (offerId: string) =>
  (await sql("select result::text, reason from offer_check where offer_id = $1 and kind = 'approval'", [offerId]))
    .rows[0];
const edit = async (who: Client, offerId: string, body: object) =>
  who.patch(`/offers/${offerId}`, body, await make.version(offerId));

test("what was public before approvals began stays, and what was not is looked at", async () => {
  switches.approval = false;
  const seller = await t.signIn("From before approvals");
  const [shown, held] = [await make.live(seller), await make.live(seller)];
  await sql("update offer set status = 'checking', published_at = null where id = $1", [held.offerId]);
  switches.approval = true;
  const look = async (offerId: string) => {
    await t.db.transaction().execute((trx) => evaluateOffer(trx, offerId));
    return (await sql("select status::text from offer where id = $1", [offerId])).rows[0].status;
  };
  for (let time = 0; time < 3; time++) expect(await look(shown.offerId)).toBe("live");
  expect(await look(held.offerId)).toBe("checking");
});

/** A listing that a person has approved. */
async function approved(who: Client, options: Parameters<typeof make.live>[1] = {}) {
  const made = await make.live(who, options);
  expect(made.status).toBe("checking");
  expect((await make.decideCheck(made.offerId, "approval")).body.status).toBe("live");
  return made;
}

test("a listing waits for a person when everything else has passed", async () => {
  const seller = await t.signIn("Waits for approval");
  const { offerId } = await make.live(seller);
  expect(await approvalOf(offerId)).toEqual({ result: "pending", reason: "to_approve" });
  expect((await inQueue("listings", offerId))?.reason).toBe("to_approve");
  const { body } = await reviewer.get(`/staff/offers/${offerId}/summary`);
  expect(body).toMatchObject({ seller: "Waits for approval", earlierPublic: 0, upheld: 0, deals: 0, signals: [] });
  expect(body.media).toHaveLength(3);
  expect((await seller.get(`/staff/offers/${offerId}/summary`)).status).toBe(403);

  // Refused, corrected and looked at again.
  await make.decideCheck(offerId, "approval", "failed", "The photos show another house");
  expect(await inQueue("listings", offerId)).toBeUndefined();
  await edit(seller, offerId, { description: "Quiet lane. The photos are of this house." });
  expect(await approvalOf(offerId)).toEqual({ result: "pending", reason: "to_approve" });
  expect((await make.decideCheck(offerId, "approval")).body.status).toBe("live");
});

test("a seller reads how long approvals took lately, once there are enough of them", async () => {
  const seller = await t.signIn("Asks how long");
  const { offerId } = await make.live(seller);
  const other = await t.signIn("Was approved");
  const past = await approved(other);
  const hours = async () => (await seller.get(`/offers/${offerId}`)).body.approvalHours;
  await measureApprovals(make.worker, 1000);
  expect(await hours()).toBeNull();
  await measureApprovals(make.worker, 1);
  expect(await hours()).toBe(1);
  // Nobody waits for it once it is public.
  expect((await other.get(`/offers/${past.offerId}`)).body).not.toHaveProperty("approvalHours");
});

test("each city has budgets from its own prices, once it has enough of them", async () => {
  const { propertyId } = await approved(await t.signIn("Sells in a city"));
  await buildSearch(make.worker);
  const { rows } = await sql(
    "select l.id from search_row s join locality l on l.id = any(s.places) and l.kind = 'city' where s.property_id = $1",
    [propertyId],
  );
  const usual = async () => (await t.client().get("/budgets")).body.cities[rows[0].id];
  await measureBudgets(make.worker, 1_000_000);
  expect(await usual()).toBeUndefined();
  await measureBudgets(make.worker, 1);
  const { sale } = await usual();
  expect(sale.length).toBeGreaterThan(0);
  expect(sale).toEqual([...sale].sort((a, b) => a - b));
});

const markOf = async (offerId: string): Promise<string> =>
  (await reviewer.get(`/staff/offers/${offerId}/summary`)).body.checks.find(
    (check: { kind: string }) => check.kind === "approval",
  ).mark;

test("a yes counts only for the words, photos and price that the reviewer saw", async () => {
  const seller = await t.signIn("Changes it meanwhile");
  const { offerId } = await make.live(seller);
  const decide = (mark: string) =>
    reviewer.post(`/staff/offers/${offerId}/decision`, {
      check: "approval",
      result: "passed",
      reason: "Fits together",
      mark,
    });
  for (const change of [{ description: "Quite another text." }, { pricePaise: 90_00_000_00 }]) {
    const seen = await markOf(offerId);
    await edit(seller, offerId, change);
    expect((await decide(seen)).body.code).toBe("CHANGED");
  }
  const seen = await markOf(offerId);
  expect((await inQueue("listings", offerId)) as object).toMatchObject({ mark: seen });
  await make.photo(seller, offerId);
  expect((await decide(seen)).body.code).toBe("CHANGED");
  expect((await decide(await markOf(offerId))).body.status).toBe("live");
});

test("a listing that was taken back and rewritten is looked at again, and one that was not is public at once", async () => {
  const seller = await t.signIn("Rewrites it");
  const { offerId } = await approved(seller);
  const again = async (change?: object) => {
    await seller.post(`/offers/${offerId}/close`, { reason: "withdrawn" });
    await seller.post(`/offers/${offerId}/reopen`);
    if (change) await edit(seller, offerId, change);
    const sent = await seller.post(`/offers/${offerId}/submit`);
    expect(sent.status).toBe(200);
    return sent.body.status;
  };
  expect(await again()).toBe("live");
  expect(await again({ description: "Words that nobody has read." })).toBe("checking");
  expect(await approvalOf(offerId)).toEqual({ result: "pending", reason: "to_approve" });
  expect((await make.decideCheck(offerId, "approval")).body.status).toBe("live");
});

test("the paper and the listing are decided with one yes", async () => {
  const seller = await t.signIn("Decided at once");
  const made = (
    await seller.post("/offers", {
      publicPlace: "1",
      intent: "sale",
      sellerRole: "owner",
      property: await make.home(),
      terms: make.SALE,
    })
  ).body;
  await make.verify(seller);
  for (let i = 0; i < 3; i++) await make.photo(seller, made.id);
  const paper = await make.paper(seller, made.id);
  await seller.post(`/offers/${made.id}/submit`);
  expect(await approvalOf(made.id)).toEqual({ result: "pending", reason: "after_checks" });
  expect(await inQueue("listings", made.id)).toBeUndefined();
  const reply = await reviewer.post(`/staff/authority/${paper.id}/decision`, {
    result: "passed",
    reason: "Deed and photos fit",
    approve: true,
    mark: await markOf(made.id),
  });
  expect(reply.body).toEqual({ result: "passed", status: "live", others: 0 });
});

test("on a public listing a new text or photo waits alone, and a large step of the price is looked at", async () => {
  const seller = await t.signIn("Changes a public listing");
  const { offerId, propertyId } = await approved(seller);
  const shown = async () => (await t.client().get(`/properties/${propertyId}`)).body;

  const text = "A new text that nobody has read.";
  expect((await edit(seller, offerId, { description: text })).body.waitingDescription).toBe(text);
  expect((await shown()).sellers[0].description).toBe(make.SALE.description);
  expect(await inQueue("texts", offerId)).toBeDefined();
  const decide = (result: string, about: string) =>
    reviewer.post(`/staff/offers/${offerId}/text`, { result, reason: "Read it", text: about });
  expect((await decide("passed", "An older text")).body.code).toBe("CHANGED");
  expect((await decide("passed", text)).body.status).toBe("live");
  expect((await shown()).sellers[0].description).toBe(text);
  await edit(seller, offerId, { description: "Another one." });
  await decide("failed", "Another one.");
  expect((await shown()).sellers[0].description).toBe(text);

  const photo = await make.photo(seller, offerId);
  const { rows } = await sql("select state::text, screening from media where id = $1", [photo]);
  expect(rows[0]).toEqual({ state: "checking", screening: "waiting" });
  expect((await shown()).media).toHaveLength(3);
  expect(await make.statusOf(offerId)).toBe("live");

  const jumps = async () =>
    (await sql("select details from fraud_signal where offer_id = $1 and kind = 'price_jump'", [offerId])).rows;
  await edit(seller, offerId, { pricePaise: 40_00_000_00 });
  expect(await jumps()).toHaveLength(0);
  await edit(seller, offerId, { pricePaise: 20_00_000_00 });
  expect(await jumps()).toEqual([{ details: { fromPaise: 45_00_000_00, pricePaise: 20_00_000_00 } }]);
  expect(await make.statusOf(offerId)).toBe("live");
});

/** A chat about an offer, with a visit that took place. */
async function chat(offerId: string, buyer: Client, visited = true, ago = "2 days") {
  const { rows } = await sql(
    "insert into conversation (offer_id, buyer_id, seller_id) select id, $2, seller_id from offer where id = $1 returning id",
    [offerId, buyer.id],
  );
  if (visited) {
    await sql(
      `insert into visit (conversation_id, starts_at, proposed_by, status) values ($1, now() - $3::interval, $2, 'completed')`,
      [rows[0].id, buyer.id, ago],
    );
  }
  return rows[0].id as string;
}
const dealOf = async (who: Client) => (await who.get("/me/deals")).body;

test("a deal counts when the buyer says yes after a visit, and silence changes nothing", async () => {
  const seller = await t.signIn("Sells to a buyer");
  const [buyer, passerBy] = [await t.signIn("Bought it"), await t.signIn("Only wrote")];
  const { offerId } = await approved(seller);
  const conversationId = await chat(offerId, buyer);
  await chat(offerId, passerBy, false);
  const names = (await seller.get(`/offers/${offerId}/buyers`)).body.items;
  expect(names.map((row: { name: string; visited: boolean }) => [row.name, row.visited])).toEqual([
    ["Bought it", true],
    ["Only wrote", false],
  ]);
  expect((await buyer.get(`/offers/${offerId}/buyers`)).status).toBe(404);
  const closed = await seller.post(`/offers/${offerId}/close`, { reason: "sold", conversationId });
  expect(closed.body).toEqual({ closed: [offerId] });
  expect((await dealOf(seller)).trust).toEqual({ deals: 0, byPaper: false, verified: false });

  const [asked] = (await dealOf(buyer)).items;
  expect(asked).toMatchObject({ mine: false, sellerSaid: "yes", buyerSaid: null, other: "Sells to a buyer" });
  const say = (who: Client, answer: string) => who.post(`/me/deals/${asked.id}`, { answer });
  expect((await say(passerBy, "yes")).status).toBe(404);
  expect((await say(seller, "yes")).body.code).toBe("WRONG_STEP");
  expect((await say(buyer, "yes")).body).toEqual({ answer: "yes", closeNow: false });
  expect((await dealOf(seller)).trust).toEqual({ deals: 1, byPaper: false, verified: false });
  // The sale fell through.
  await seller.post(`/offers/${offerId}/reopen`);
  expect((await dealOf(seller)).trust.deals).toBe(0);
});

test("three buyers and one deed make a verified seller, who loses it with a false listing", async () => {
  const seller = await t.signIn("Earns trust");
  const buyer = await t.signIn("Buys everything");
  for (const [at, name] of ["First buyer", "Second buyer", "First buyer again"].entries()) {
    const { offerId } = await approved(seller);
    const who = at === 1 ? await t.signIn(name) : buyer;
    const conversationId = await chat(offerId, who);
    await seller.post(`/offers/${offerId}/close`, { reason: "sold", conversationId });
    const deal = (await dealOf(who)).items.find((row: { offerId: string }) => row.offerId === offerId);
    await who.post(`/me/deals/${deal.id}`, { answer: "yes" });
  }
  // One buyer counts once.
  expect((await dealOf(seller)).trust).toEqual({ deals: 2, byPaper: false, verified: false });

  const elsewhere = await approved(seller);
  await seller.post(`/offers/${elsewhere.offerId}/close`, { reason: "sold" });
  const deal = (await dealOf(seller)).items.find((row: { offerId: string }) => row.offerId === elsewhere.offerId);
  const documentId = await make.document(seller, "checklist");
  const paper = await seller.post(`/me/deals/${deal.id}/paper`, { documentId });
  expect(paper.status).toBe(201);
  expect((await seller.post(`/me/deals/${deal.id}/paper`, { documentId })).body.code).toBe("WRONG_STEP");
  expect((await queue("papers")).some((row) => row.id === paper.body.id)).toBe(true);
  await reviewer.post(`/staff/papers/${paper.body.id}/decision`, { result: "passed", reason: "Registered deed" });
  expect((await dealOf(seller)).trust).toEqual({ deals: 3, byPaper: true, verified: true });
  const left = await sql("select delete_after <= now() as over from document where id = $1", [documentId]);
  expect(left.rows[0].over).toBe(true);

  // A deed that was read wrongly takes its deal with it.
  const revoke = (id: string) =>
    reviewer.post(`/staff/papers/${id}/revoke`, { reason: "The deed is of another house" });
  expect((await revoke(paper.body.id)).status).toBe(200);
  expect((await dealOf(seller)).trust).toEqual({ deals: 2, byPaper: false, verified: false });
  const better = await seller.post(`/me/deals/${deal.id}/paper`, {
    documentId: await make.document(seller, "checklist"),
  });
  await reviewer.post(`/staff/papers/${better.body.id}/decision`, { result: "passed", reason: "The right deed" });
  expect((await dealOf(seller)).trust).toEqual({ deals: 3, byPaper: true, verified: true });

  const free = await make.live(seller);
  expect(free.status).toBe("live");
  expect((await t.client().get(`/properties/${free.propertyId}`)).body.sellers[0]).toMatchObject({
    verified: true,
    deals: 3,
  });
  // Land is looked at whoever offers it, and so is everybody whose number is new.
  const land = await make.live(seller, { property: await make.plot("77/1") });
  expect(await approvalOf(land.offerId)).toMatchObject({ reason: "to_approve" });
  await sql(
    `insert into contact_change (account_id, kind, new_hash, new_encrypted, code_hash, code_ends_at, done_at)
     values ($1, 'phone', '\\x01', '\\x01', '\\x01', now(), now())`,
    [seller.id],
  );
  expect((await make.live(seller)).status).toBe("checking");

  const angry = await t.signIn("Reports a false listing");
  const { number } = (
    await angry.post("/complaints", {
      category: "fake_listing",
      subjectType: "offer",
      subjectId: free.offerId,
      description: "There is no such house at this place.",
    })
  ).body;
  await reviewer.post(`/staff/complaints/${number}/decision`, { outcome: "upheld", reason: "Nothing stands there" });
  expect((await dealOf(seller)).trust).toEqual({ deals: 0, byPaper: false, verified: false });
  expect(await make.statusOf(free.offerId)).toBe("live");
  expect((await inQueue("listings", free.offerId))?.reason).toBe("trust_lost");
  expect(await make.evaluate(free.offerId)).toBe("live");
  await make.decideCheck(free.offerId, "approval");
  expect(await inQueue("listings", free.offerId)).toBeUndefined();
});

test("fraud confirmed in a chat message takes the trust of its sender away", async () => {
  const seller = await t.signIn("Writes a false message");
  const buyer = await t.signIn("Reads it");
  const { offerId } = await approved(seller);
  const conversationId = await chat(offerId, buyer);
  await sql(
    `insert into deal (offer_id, seller_id, reason, seller_said, by_paper, confirmed_at, counts)
     values ($1, $2, 'let', 'yes', true, now() - interval '1 day', true)`,
    [offerId, seller.id],
  );
  expect((await dealOf(seller)).trust.deals).toBe(1);
  await sql(
    "update offer_check set reason = 'verified_seller', decided_by = null where offer_id = $1 and kind = 'approval'",
    [offerId],
  );
  const messageId = crypto.randomUUID();
  await seller.post(`/conversations/${conversationId}/messages`, { id: messageId, body: "Pay the token today" });
  const { number } = (
    await buyer.post("/complaints", {
      category: "fraud",
      subjectType: "message",
      subjectId: messageId,
      description: "They took a token for a house that is not theirs.",
    })
  ).body;
  await reviewer.post(`/staff/complaints/${number}/decision`, { outcome: "upheld", reason: "The payment is proven" });
  expect((await dealOf(seller)).trust.deals).toBe(0);
  expect((await inQueue("listings", offerId))?.reason).toBe("trust_lost");
});

test("two weeks after a visit both are asked, and different answers stop the listing", async () => {
  const seller = await t.signIn("Still offers it");
  const buyer = await t.signIn("Says it is theirs");
  const { offerId } = await approved(seller);
  await chat(offerId, buyer, true, "15 days");
  await askAboutDeals(make.worker);
  await askAboutDeals(make.worker);
  const [asked] = (await dealOf(buyer)).items;
  expect((await dealOf(buyer)).items).toHaveLength(1);
  expect((await seller.post(`/me/deals/${asked.id}`, { answer: "no" })).body.closeNow).toBe(false);
  expect(await make.statusOf(offerId)).toBe("live");
  await buyer.post(`/me/deals/${asked.id}`, { answer: "yes" });
  expect((await seller.get(`/offers/${offerId}`)).body).toMatchObject({
    status: "paused",
    closedReason: "staff:deal_disputed",
  });
  const raised = await sql("select 1 from fraud_signal where offer_id = $1 and kind = 'deal_disputed'", [offerId]);
  expect(raised.rowCount).toBe(1);
});
