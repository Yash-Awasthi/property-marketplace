import { afterAll, beforeAll, expect, test } from "vitest";
import { writeViews } from "../../src/views.ts";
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

const checkOf = (body: { checks: { kind: string; result: string; reason: string }[] }, kind: string) =>
  body.checks.find((check) => check.kind === kind)!;

test("a home goes from draft to public only after every check", async () => {
  const seller = await t.signIn("Owner Asha");
  const made = await seller.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
  });
  const early = await seller.post(`/offers/${made.body.id}/submit`);
  expect(early).toMatchObject({ status: 422, body: { code: "INCOMPLETE" } });
  expect(early.body.missing).toEqual(["price", "tribal_land", "ownership", "photos", "authority", "identity"]);
  expect((await t.client().get(`/properties/${made.body.propertyId}`)).status).toBe(404);

  const other = await t.signIn("Owner Bela");
  const { offerId, propertyId, status } = await make.live(other);
  expect(status).toBe("live");
  const page = (await t.client().get(`/properties/${propertyId}`)).body;
  expect(page.available).toBe(true);
  expect(page.sellers).toHaveLength(1);
  expect(page.sellers[0].checks.map((check: { kind: string }) => check.kind)).toEqual(["identity"]);
  expect(page.media).toHaveLength(3);
  expect(page.media[0].variants[0].url).toContain("/v1/files/");
  expect(JSON.stringify(page)).not.toContain(other.phone);
  const picture = await t.client().get(page.media[0].variants[0].url.replace("/v1", ""));
  expect(picture.headers["content-type"]).toBe("image/webp");
  await writeViews(t.db);
  expect((await other.get(`/offers/${offerId}`)).body.last30Days.views).toBe(1);
});

test("the deposit limit and the smallest farm plot are enforced", async () => {
  const landlord = await t.signIn("Landlord");
  await expect(make.live(landlord, { intent: "rent", terms: { depositPaise: 60_001_00 } })).rejects.toThrow(
    "DEPOSIT_TOO_HIGH",
  );
  const fine = await t.signIn("Fair landlord");
  const { offerId, status } = await make.live(fine, { intent: "rent", terms: { depositPaise: 60_000_00 } });
  expect(status).toBe("live");
  const raised = await fine.patch(`/offers/${offerId}`, { depositPaise: 80_000_00 }, await make.version(offerId));
  expect(raised.body).toMatchObject({ code: "DEPOSIT_TOO_HIGH", mostPaise: 60_000_00 });

  const farmer = await t.signIn("Farmer");
  const small = await make.plot("901/7", { type: "farmland", details: { landUse: "agricultural" } });
  await expect(make.live(farmer, { property: small })).rejects.toThrow("PLOT_TOO_SMALL");
});

test("land needs the live checks of its state, and tribal land always needs a reviewer", async () => {
  const seller = await t.signIn("Land");
  const property = await make.plot("333/9", { area: { value: 0.1, unit: "acre" } });
  const { offerId } = await make.live(seller, { property, terms: { tribalLand: "unknown" } });
  const waiting = (await seller.get(`/offers/${offerId}`)).body;
  expect(checkOf(waiting, "live_video").result).toBe("passed");
  expect(checkOf(waiting, "site_visit").result).toBe("passed");
  expect(checkOf(waiting, "tribal_land").result).toBe("pending");
  expect(waiting.status).toBe("checking");
  const done = await make.decideCheck(offerId, "tribal_land");
  expect(done.body.status).toBe("live");
});

test("two people who both prove identity and claim ownership freeze the property", async () => {
  const first = await t.signIn("Claim A");
  const second = await t.signIn("Claim B");
  const [reviewer] = await make.reviewers();
  const { propertyId, offerId } = await make.live(first);
  const rival = await make.live(second, { propertyId });
  expect(rival.status).toBe("checking");
  expect((await t.client().get(`/properties/${propertyId}`)).body).toMatchObject({ frozen: true, available: true });
  const notices = (await first.get("/me/notifications")).body.items.map((item: { template: string }) => item.template);
  expect(notices).toContain("ownership_question");
  await reviewer.post(`/staff/offers/${rival.offerId}/decision`, { action: "remove", reason: "Forged deed" });
  await make.decideCheck(offerId, "dispute");
  expect((await t.client().get(`/properties/${propertyId}`)).body.frozen).toBe(false);
  expect((await second.get(`/offers/${rival.offerId}`)).body).toMatchObject({
    status: "removed",
    closedReason: "Forged deed",
  });
});

test("phone numbers and unfair preferences send a live offer back to review", async () => {
  const seller = await t.signIn("Words");
  const { offerId } = await make.live(seller);
  const edited = await seller.patch(
    `/offers/${offerId}`,
    { description: "Only for Hindu family. Call 98765 43210" },
    await make.version(offerId),
  );
  expect(edited.body.status).toBe("checking");
  const fixed = await seller.patch(
    `/offers/${offerId}`,
    { description: "Any family is welcome." },
    await make.version(offerId),
  );
  expect(fixed.body.status).toBe("live");
});

test("a new text is not covered by the approval of the old one", async () => {
  const seller = await t.signIn("New words");
  const { offerId } = await make.live(seller);
  const write = async (description: string) =>
    (await seller.patch(`/offers/${offerId}`, { description }, await make.version(offerId))).body.status;
  expect(await write("Call 98765 43210 on Sundays.")).toBe("checking");
  expect((await make.decideCheck(offerId, "words")).body.status).toBe("live");
  expect(await write("Only for one religion. Call 98765 43211.")).toBe("checking");
});

test("a decision counts only for the text the reviewer was shown", async () => {
  const seller = await t.signIn("Changes it meanwhile");
  const { offerId } = await make.live(seller);
  const [reviewer] = await make.reviewers();
  const write = async (description: string) =>
    (await seller.patch(`/offers/${offerId}`, { description }, await make.version(offerId))).body.status;
  const shown = async () => {
    const { items } = (await reviewer.get("/staff/queues/offers")).body;
    return items.find((item: { offerId: string; kind: string }) => item.offerId === offerId && item.kind === "words");
  };
  const decide = (mark: unknown) =>
    reviewer.post(`/staff/offers/${offerId}/decision`, {
      check: "words",
      result: "passed",
      reason: "The number of the office",
      mark,
    });
  await write("Call 98765 43210 on Sundays.");
  const { mark } = await shown();
  expect(mark).toMatch(/^[0-9a-f]{64}$/);
  await write("Only for one religion. Call 98765 43211.");
  expect(await decide(mark)).toMatchObject({ status: 409, body: { code: "CHANGED" } });
  expect((await decide(undefined)).status).toBe(400);
  expect(await make.statusOf(offerId)).toBe("checking");
  expect((await decide((await shown()).mark)).body.status).toBe("live");
});

test("a state without reviewed rules cannot publish", async () => {
  const { rows } = await t.owner.query(
    `insert into locality (official_code, state_code, district, name_en, latitude, longitude, search_keys)
     values ('KL-T', 'KL', 'Kochi', 'Kochi', 9.93, 76.26, 'kc') returning id`,
  );
  const seller = await t.signIn("Kerala");
  const property = await make.home({
    localityId: rows[0].id,
    latitude: 9.93,
    longitude: 76.26,
    typedAddress: "MG Road, Kochi, Kerala",
  });
  await expect(make.live(seller, { property })).rejects.toThrow("STATE_CLOSED");
  expect((await seller.post("/states/KL/interest")).status).toBe(204);
});

const sql = (text: string, values: unknown[]) => t.owner.query(text, values);
const reasonOf = async (offerId: string, kind: string) =>
  (await sql("select result::text, reason from offer_check where offer_id = $1 and kind = $2", [offerId, kind]))
    .rows[0];

test("land goes back to review when a live check ends", async () => {
  const wanted = (checks: string) =>
    sql(
      "update state_rule_set set rules = jsonb_set(rules, '{landChecks}', to_jsonb($1::text)) where state_code = 'CG'",
      [checks],
    );
  await wanted("both");
  const seller = await t.signIn("Ending checks");
  const { offerId, status } = await make.live(seller, { property: await make.plot("77/1") });
  expect(status).toBe("live");
  await sql("update site_visit set expires_at = now() - interval '1 minute' where offer_id = $1", [offerId]);
  expect(await make.evaluate(offerId)).toBe("checking");
  expect(await reasonOf(offerId, "site_visit")).toEqual({ result: "expired", reason: "ended" });
  await make.passLand(offerId);
  expect(await make.statusOf(offerId)).toBe("live");
  await sql("update live_video_check set result = 'failed' where offer_id = $1", [offerId]);
  expect(await make.evaluate(offerId)).toBe("checking");
  await wanted("video");
});

test("each role needs its own papers", async () => {
  const son = await t.signIn("Representative");
  const helped = await make.live(son, { role: "representative" });
  expect(helped.status).toBe("live");
  await sql("update authority set revoked_at = now() where offer_id = $1 and kind = 'title'", [helped.offerId]);
  expect(await make.evaluate(helped.offerId)).toBe("checking");

  const broker = await t.signIn("Broker");
  const listed = await make.live(broker, { role: "broker" });
  expect(listed.status).toBe("live");
  await sql("update authority set revoked_at = now() where offer_id = $1 and kind = 'title'", [listed.offerId]);
  await make.evaluate(listed.offerId);
  expect(await reasonOf(listed.offerId, "authority")).toEqual({ result: "pending", reason: "owner_title_needed" });

  const owner = await t.signIn("Wrong paper");
  const wrong = await make.live(owner);
  await sql("update authority set kind = 'power_of_attorney' where offer_id = $1", [wrong.offerId]);
  await make.evaluate(wrong.offerId);
  expect(await reasonOf(wrong.offerId, "authority")).toEqual({ result: "pending", reason: "wrong_paper" });
});

test("a paper that has ended does not cover for one that is valid", async () => {
  const seller = await t.signIn("Two papers");
  const { offerId } = await make.live(seller);
  await sql("update authority set expires_at = now() - interval '1 day' where offer_id = $1", [offerId]);
  expect(await make.evaluate(offerId)).toBe("checking");
  expect(await reasonOf(offerId, "authority")).toEqual({ result: "expired", reason: "ended" });
  await make.decidePaper((await make.paper(seller, offerId)).id);
  expect(await make.statusOf(offerId)).toBe("live");
});

test("photos deleted after the approval take the offer back, and a decision counts for the same photos only", async () => {
  const seller = await t.signIn("Photos");
  const { offerId } = await make.live(seller);
  await sql('update media set private_details = \'{"copyOf": "x"}\' where offer_id = $1', [offerId]);
  expect(await make.evaluate(offerId)).toBe("checking");
  const allowed = await make.decideCheck(offerId, "media");
  expect(allowed.body.status).toBe("live");
  const { rows } = await sql("select id from media where offer_id = $1 order by position", [offerId]);
  expect((await seller.delete(`/media/${rows[0].id}`)).status).toBe(204);
  expect(await make.statusOf(offerId)).toBe("checking");
  expect((await reasonOf(offerId, "media")).reason).toBe("more_photos");
});

test("one unedited photo is needed", async () => {
  const seller = await t.signIn("Edited photos");
  const { offerId } = await make.live(seller);
  await sql("update media set altered = true where offer_id = $1", [offerId]);
  expect(await make.evaluate(offerId)).toBe("checking");
  expect((await reasonOf(offerId, "media")).reason).toBe("only_edited_photos");
});

test("small plots cut from one survey number are held together", { timeout: 60_000 }, async () => {
  const at = await make.spot("Kachna");
  const plots = ["12/3", "12 / 3", "12-3", "१२/३", "12/3 "];
  const offers: string[] = [];
  const seller = await t.signIn("Colony");
  for (const [index, khasra] of plots.entries()) {
    const identity = { khasra, plot: String(index + 1) };
    const property = await make.plot(khasra, { ...at, latitude: at.latitude + index * 0.002, identity });
    offers.push((await make.live(seller, { property })).offerId);
  }
  const { rows } = await sql("select id::text, status::text from offer where id = any($1)", [offers]);
  expect(rows.map((row) => row.status)).toEqual(plots.map(() => "checking"));
  expect((await reasonOf(offers.at(-1)!, "rera")).reason).toBe("many_small_plots");
});

test("a claim without proof hides nothing", async () => {
  const owner = await t.signIn("Proven");
  const claimant = await t.signIn("Unproven");
  const { propertyId, offerId } = await make.live(owner);
  await make.verify(claimant);
  const made = await claimant.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    propertyId,
    terms: make.SALE,
  });
  for (let i = 0; i < 3; i++) await make.photo(claimant, made.body.id);
  await make.paper(claimant, made.body.id);
  await claimant.post(`/offers/${made.body.id}/submit`);
  expect(await make.statusOf(offerId)).toBe("live");
  expect((await t.client().get(`/properties/${propertyId}`)).body.frozen).toBe(false);
  expect((await reasonOf(made.body.id, "dispute")).reason).toBe("rival_claim");
});

test("two rival claims proved at the same moment are both seen", async () => {
  const [one, two] = [await t.signIn("Rival one"), await t.signIn("Rival two")];
  const first = await make.live(one);
  const second = await make.live(two, { propertyId: first.propertyId });
  await sql("update property set status = 'open' where id = $1", [first.propertyId]);
  await sql("update offer_check set decided_by = null, evidence = null where offer_id = any($1)", [
    [first.offerId, second.offerId],
  ]);
  await Promise.all([make.evaluate(first.offerId), make.evaluate(second.offerId)]);
  const { rows } = await sql("select status::text from property where id = $1", [first.propertyId]);
  expect(rows[0].status).toBe("frozen");
});

test("a lost dispute removes the offer and names who decided", async () => {
  const { rivalOfferId, offerId } = await make.frozenProperty();
  const [reviewer] = await make.reviewers();
  await make.decideCheck(rivalOfferId, "dispute", "failed", "The deed was cancelled in 2019");
  expect(await make.statusOf(rivalOfferId)).toBe("removed");
  expect(await make.statusOf(offerId)).not.toBe("removed");
  const { rows } = await sql(
    "select actor_id::text as actor from audit_event where action = 'offer.remove' and subject_id = $1",
    [rivalOfferId],
  );
  expect(rows).toEqual([{ actor: reviewer.id }]);
});

/** A broker names this owner, who says yes. Every other check of the offer passes. */
async function brokerFor(owner: Awaited<ReturnType<Test["signIn"]>>, propertyId: string) {
  const broker = await t.signIn("Broker of a loser");
  const { offerId } = await make.live(broker, { role: "broker", propertyId });
  await sql("delete from authority where offer_id = $1", [offerId]);
  await broker.post(`/offers/${offerId}/authority`, { kind: "owner_consent", ownerContact: owner.phone });
  const { items } = (await owner.get("/me/consent-requests")).body;
  const asked = items.find((item: { offerId: string }) => item.offerId === offerId);
  const said = await owner.post(`/me/consent-requests/${asked.id}`, { allow: true });
  await make.evaluate(offerId);
  return { offerId, said: said.body };
}

test("the title of a removed offer carries no broker", { timeout: 60_000 }, async () => {
  const [reviewer] = await make.reviewers();
  const { rivalOfferId, offerId, propertyId, rival } = await make.frozenProperty();
  await make.decideCheck(rivalOfferId, "dispute", "failed", "The deed was cancelled in 2019");
  await make.decideCheck(offerId, "dispute");
  const lost = await brokerFor(rival, propertyId);
  expect(lost.said).toEqual({ allowed: true, ownershipChecked: false });
  expect(await make.statusOf(lost.offerId)).toBe("checking");

  // An offer of a broker that already rests on the title goes with it.
  const owner = await t.signIn("Owner with a broker");
  const own = await make.live(owner);
  const resting = await brokerFor(owner, own.propertyId);
  expect(resting.said.ownershipChecked).toBe(true);
  expect(await make.statusOf(resting.offerId)).toBe("live");
  await reviewer.post(`/staff/offers/${own.offerId}/decision`, { action: "remove", reason: "Forged deed" });
  expect(await make.statusOf(resting.offerId)).toBe("checking");
});

test("an ended consent hides no valid one, and a consent without a giver counts for nothing", async () => {
  const broker = await t.signIn("Broker with two consents");
  const { offerId } = await make.live(broker, { role: "broker" });
  await sql(
    `insert into authority (offer_id, kind, granted_by, result, checked_at, expires_at)
     select $1, 'owner_consent', $2, 'passed', now(), now() - interval '1 hour'`,
    [offerId, (await t.signIn("Earlier owner")).id],
  );
  expect(await make.evaluate(offerId)).toBe("live");
  await sql("update authority set granted_by = null where offer_id = $1 and kind = 'owner_consent'", [offerId]);
  expect(await make.evaluate(offerId)).toBe("checking");
});

test("a closed state and a restricted seller pause the offer, which comes back by itself", async () => {
  const seller = await t.signIn("Paused");
  const { offerId } = await make.live(seller);
  await sql("update account set status = 'restricted' where id = $1", [seller.id]);
  expect(await make.evaluate(offerId)).toBe("paused");
  await sql("update account set status = 'active' where id = $1", [seller.id]);
  expect(await make.evaluate(offerId)).toBe("live");

  // What waits for the seller's own word does not come back by itself.
  await sql("update offer set status = 'paused', closed_reason = null where id = $1", [offerId]);
  expect(await make.evaluate(offerId)).toBe("paused");
});

test("an offer without a complete price never reaches the last step", async () => {
  const seller = await t.signIn("No deposit");
  const { offerId } = await make.live(seller, { intent: "rent" });
  await sql("update offer set status = 'checking', deposit_paise = null where id = $1", [offerId]);
  expect(await make.evaluate(offerId)).toBe("draft");
  expect((await seller.post(`/offers/${offerId}/submit`)).body.code).toMatch(/INCOMPLETE|PRICE_NEEDED/);
});

test("every order of the same events ends in the same state", { timeout: 120_000 }, async () => {
  const seller = await t.signIn("Any order");
  const { offerId } = await make.live(seller, { property: await make.plot("88/2") });
  const { rows: photos } = await sql("select id from media where offer_id = $1 order by position", [offerId]);
  const events: [string, unknown[]][] = [
    ["update authority set expires_at = now() + interval '1 day' where offer_id = $1", [offerId]],
    ["update live_video_check set result = 'failed' where offer_id = $1", [offerId]],
    ["update media set altered = true where id = $1", [photos[0].id]],
    ["update offer set description = 'Quiet and green.' where id = $1", [offerId]],
    ["update account set status = 'restricted' where id = $1", [seller.id]],
    ["update account set status = 'active' where id = $1", [seller.id]],
    ["update live_video_check set result = 'passed' where offer_id = $1", [offerId]],
  ];
  // The state after the last of two events on one row depends on their order, so those keep it.
  const later = new Map([
    [5, 4],
    [6, 1],
  ]);
  const ends = new Set<string>();
  for (let run = 0; run < 50; run++) {
    await sql("update media set altered = false where offer_id = $1", [offerId]);
    const order = events.map((_, index) => index).sort(() => Math.random() - 0.5);
    for (const [after, first] of later) {
      const [a, b] = [order.indexOf(first), order.indexOf(after)];
      if (a > b) [order[a], order[b]] = [after, first];
    }
    for (const index of order) {
      await sql(...events[index]!);
      await make.evaluate(offerId);
    }
    const { rows } = await sql(
      "select string_agg(kind || result::text || coalesce(reason, ''), ',' order by kind) as checks from offer_check where offer_id = $1",
      [offerId],
    );
    ends.add(`${await make.statusOf(offerId)} ${rows[0].checks}`);
  }
  expect([...ends]).toHaveLength(1);
  expect([...ends][0]).toMatch(/^live /);
});
