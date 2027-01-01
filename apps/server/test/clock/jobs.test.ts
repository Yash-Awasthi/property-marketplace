import { afterAll, beforeAll, expect, test } from "vitest";
import * as clock from "../../src/clock.ts";
import { findSignals } from "../../src/clock.ts";
import { env } from "../../src/env.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker, PDF } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let admin: Client;
let seller: Client;
let offerId: string;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  admin = await t.signIn("Clock admin");
  await t.makeStaff(admin.id, "admin");
  seller = await t.signIn("Papers Seller");
  await make.verify(seller);
  ({ offerId } = await make.live(seller));
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const notices = async (who: Client) =>
  (await who.get("/me/notifications")).body.items.map((item: { template: string }) => item.template);

const state = async (offerId: string) =>
  (await t.owner.query("select status::text, closed_reason from offer where id = $1", [offerId])).rows[0];
/** Copies of one live offer, each on its own copy of the property. */
const copies = async (offerId: string, count: number) =>
  (
    await t.owner.query(
      `with source as (select * from offer where id = $1),
       places as (
         insert into property
         select (jsonb_populate_record(null::property, to_jsonb(p) || jsonb_build_object('id', uuidv7()))).*
         from property p, generate_series(1, $2::int) where p.id = (select property_id from source)
         returning id)
       insert into offer
       select (jsonb_populate_record(null::offer, to_jsonb(source) || jsonb_build_object('id', uuidv7(), 'property_id', places.id))).*
       from source, places returning id`,
      [offerId, count],
    )
  ).rows.map((row) => row.id as string);

test("an offer is paused only 48 hours after a saved question, ended later, and returns when confirmed", async () => {
  const seller = await t.signIn("Forgetful");
  const { offerId } = await make.live(seller);
  // As old as after a worker that was away for some days.
  const age = (days: number) =>
    t.owner.query("update offer set availability_confirmed_at = now() - make_interval(days => $2) where id = $1", [
      offerId,
      days,
    ]);
  const askedHoursAgo = (hours: number) =>
    t.owner.query(
      "update notification set created_at = now() - make_interval(hours => $2) where account_id = $1 and template = 'availability_ask'",
      [seller.id, hours],
    );
  const status = async () => (await state(offerId)).status;
  const questions = async () => (await notices(seller)).filter((name: string) => name === "availability_ask").length;

  await age(13);
  await clock.reviewAvailability(make.worker);
  await clock.reviewAvailability(make.worker);
  expect(await status()).toBe("live");
  expect(await questions()).toBe(1);

  await age(17);
  await clock.reviewAvailability(make.worker);
  await clock.reviewAvailability(make.worker);
  expect(await status()).toBe("live");
  await askedHoursAgo(47);
  await clock.reviewAvailability(make.worker);
  expect(await status()).toBe("live");
  await askedHoursAgo(49);
  await clock.reviewAvailability(make.worker);
  expect(await status()).toBe("paused");

  await seller.post(`/offers/${offerId}/confirm-availability`);
  expect(await status()).toBe("live");
  await age(60);
  await clock.reviewAvailability(make.worker);
  expect(await status()).toBe("live");
  await askedHoursAgo(49);
  await clock.reviewAvailability(make.worker);
  expect(await status()).toBe("paused");
  await askedHoursAgo(33 * 24);
  await clock.reviewAvailability(make.worker);
  expect(await status()).toBe("expired");
  expect((await seller.post(`/offers/${offerId}/reopen`)).body.status).toBe("draft");
});

test("a seller who turned notices off is still asked on the site", async () => {
  const seller = await t.signIn("Quiet seller");
  const { offerId } = await make.live(seller);
  await t.owner.query(
    `insert into notification_choice (account_id, topic, channel, enabled)
     select $1, 'offers', channel, false from unnest(array['site', 'browser', 'email', 'sms']) as channel`,
    [seller.id],
  );
  await t.owner.query("update offer set availability_confirmed_at = now() - interval '13 days' where id = $1", [
    offerId,
  ]);
  await clock.reviewAvailability(make.worker);
  expect(await notices(seller)).toContain("availability_ask");
});

test("the clock neither ends nor brings back an offer that staff or a restriction paused", async () => {
  const seller = await t.signIn("Held");
  const { offerId } = await make.live(seller);
  for (const reason of ["staff:fake_listing", "state_closed", "account_restricted"]) {
    await t.owner.query(
      "update offer set status = 'paused', closed_reason = $2, availability_confirmed_at = now() - interval '90 days' where id = $1",
      [offerId, reason],
    );
    await clock.reviewAvailability(make.worker);
    expect(await state(offerId)).toEqual({ status: "paused", closed_reason: reason });
  }
});
test("an offer that comes back keeps the date its seller gave, and is asked about before it is paused", async () => {
  const seller = await t.signIn("Returning");
  const { offerId } = await make.live(seller);
  await t.owner.query("update offer set availability_confirmed_at = now() - interval '60 days' where id = $1", [
    offerId,
  ]);
  await clock.reviewAvailability(make.worker);
  await t.owner.query("update notification set created_at = now() - interval '9 days' where account_id = $1", [
    seller.id,
  ]);
  await t.owner.query("update offer set status = 'checking' where id = $1", [offerId]);
  await make.verify(seller);
  const { rows } = await t.owner.query(
    "select status::text, availability_confirmed_at < now() - interval '59 days' as kept from offer where id = $1",
    [offerId],
  );
  expect(rows[0]).toEqual({ status: "live", kept: true });
  await clock.reviewAvailability(make.worker);
  expect((await state(offerId)).status).toBe("live");
});

test("an expired identity check hides the offer and the badge", async () => {
  const seller = await t.signIn("Expired");
  const { offerId, propertyId } = await make.live(seller);
  await t.owner.query("update verification set expires_at = now() - interval '1 minute' where account_id = $1", [
    seller.id,
  ]);
  await clock.endOldChecks(make.worker);
  expect((await seller.get(`/offers/${offerId}`)).body.status).toBe("checking");
  expect((await t.client().get(`/properties/${propertyId}`)).body.sellers).toEqual([]);
  await make.verify(seller);
  expect((await seller.get(`/offers/${offerId}`)).body.status).toBe("live");
});

const project = async (reraNumber: string) => ({
  ...(await make.home()),
  type: "project",
  bedrooms: undefined,
  projectName: `Project ${reraNumber}`,
  identity: { reraNumber },
});

test("each project ends with its own registration", async () => {
  const builder = await t.signIn("Builder of two");
  const first = await make.live(builder, { role: "builder", property: await project("PCGRERA010120000101") });
  const second = await make.live(builder, { role: "builder", property: await project("PCGRERA010120000102") });
  expect([first.status, second.status]).toEqual(["live", "live"]);
  await t.owner.query(
    "update verification set expires_at = now() - interval '1 minute' where account_id = $1 and reference = 'PCGRERA010120000101'",
    [builder.id],
  );
  await clock.endOldChecks(make.worker);
  expect((await state(first.offerId)).status).toBe("checking");
  expect((await state(second.offerId)).status).toBe("live");
});

test("a registration of the office that a colleague renewed counts", async () => {
  const broker = await t.signIn("Broker in an office");
  const colleague = await t.signIn("Renewing colleague");
  const { offerId } = await make.live(broker, { role: "broker" });
  const { rows } = await t.owner.query(
    "insert into organisation (name, kind, created_by) values ('Renewed Homes', 'broker', $1) returning id",
    [broker.id],
  );
  const office = rows[0].id;
  await t.owner.query("update offer set organisation_id = $2 where id = $1", [offerId, office]);
  await t.owner.query(
    `update verification set organisation_id = $2, expires_at = now() - interval '1 minute'
     where account_id = $1 and kind = 'rera_agent'`,
    [broker.id, office],
  );
  await t.owner.query(
    `insert into verification (account_id, organisation_id, kind, provider, result, checked_at, reference, expires_at)
     values ($1, $2, 'rera_agent', 'document_review', 'passed', now(), 'TEST-0001', now() + interval '1 year')`,
    [colleague.id, office],
  );
  const badges = async () =>
    (await t.client().get(`/sellers/${broker.id}`)).body.checks.map((check: { kind: string }) => check.kind);
  expect(await badges()).toContain("rera_agent");
  const { rows: before } = await t.owner.query("select version from offer where id = $1", [offerId]);
  await clock.endOldChecks(make.worker);
  expect((await state(offerId)).status).toBe("live");
  const { rows: after } = await t.owner.query("select version from offer where id = $1", [offerId]);
  expect(after).toEqual(before);
  // The registration of an office says nothing about an offer outside it.
  await t.owner.query("update offer set organisation_id = null where id = $1", [offerId]);
  expect(await badges()).not.toContain("rera_agent");
});

test("a power of attorney or an owner's title that ends takes the offer back, after a reminder", async () => {
  const son = await t.signIn("Representative");
  const helped = await make.live(son, { role: "representative" });
  const broker = await t.signIn("Broker on a title");
  const listed = await make.live(broker, { role: "broker" });
  const end = async (when: string) => {
    for (const [id, kind] of [
      [helped.offerId, "power_of_attorney"],
      [listed.offerId, "title"],
    ]) {
      await t.owner.query(
        `update authority set expires_at = now() + interval '${when}' where offer_id = $1 and kind = $2`,
        [id, kind],
      );
      await t.owner.query(
        "update offer_check set expires_at = (select min(expires_at) from authority where offer_id = $1) where offer_id = $1 and kind = 'authority'",
        [id],
      );
    }
    await clock.checkLandAppointments(make.worker);
  };
  await end("10 days");
  for (const who of [son, broker]) expect(await notices(who)).toContain("check_ends_soon");
  for (const { offerId } of [helped, listed]) expect((await state(offerId)).status).toBe("live");
  await end("-1 minute");
  for (const { offerId } of [helped, listed]) expect((await state(offerId)).status).toBe("checking");
});

test("a late report reaches an administrator once", async () => {
  const { number } = (
    await t.client().post("/complaints", { category: "service", subjectType: "service", description: "No reply yet" })
  ).body;
  await clock.raiseLateComplaints(make.worker);
  const late = async () =>
    (await admin.get("/me/notifications")).body.items.filter(
      (item: { data: { number?: number } }) => item.data.number === number,
    );
  expect(await late()).toHaveLength(0);
  await t.owner.query(
    "update complaint set created_at = now() - interval '6 days', acknowledged_at = now(), resolve_by = now() + interval '1 day' where number = $1",
    [number],
  );
  await clock.raiseLateComplaints(make.worker);
  await clock.raiseLateComplaints(make.worker);
  expect(await late()).toHaveLength(1);
});

/** A day and an hour go by for the searches of one person and for every publication. */
const pass = async (who: Client) => {
  await t.owner.query(
    `update saved_search set created_at = created_at - interval '25 hours', last_sent_at = last_sent_at - interval '25 hours',
       seen_until = seen_until - interval '25 hours' where account_id = $1`,
    [who.id],
  );
  await t.owner.query("update offer set published_at = published_at - interval '25 hours'");
};
const found = async (who: Client) =>
  (await who.get("/me/notifications")).body.items
    .filter((item: { template: string }) => item.template === "search_match")
    .map((item: { data: { count: number } }) => item.data.count);
const consent = (who: Client, given: boolean) => who.post("/me/consents", { purpose: "alerts", given });

/** As the worker does it: the rows of what changed are built first. */
async function alerts() {
  await clock.buildSearch(make.worker);
  await clock.sendSearchAlerts(make.worker);
}

test("a daily alert comes once a day, leaves out sold homes and stops when consent ends", async () => {
  const buyer = await t.signIn("Alerted");
  const { id: localityId } = await make.place("Mowa");
  await buyer.post("/me/searches", { name: "Mowa", filters: { locality: localityId } });
  await consent(buyer, true);
  const check = () => alerts();

  await pass(buyer);
  await check();
  expect(await found(buyer)).toHaveLength(0);
  const seller = await t.signIn("Mowa seller");
  const offer = await make.live(seller, { property: await make.home(await make.spot("Mowa")) });
  await check();
  expect(await found(buyer)).toHaveLength(0);
  await pass(buyer);
  await check();
  await check();
  expect(await found(buyer)).toEqual([1]);
  await seller.post(`/offers/${offer.offerId}/close`, { reason: "sold" });
  await pass(buyer);
  await check();
  expect(await found(buyer)).toHaveLength(1);
  await make.live(await t.signIn("Mowa two"), { property: await make.home(await make.spot("Mowa")) });
  await consent(buyer, false);
  await pass(buyer);
  await check();
  expect(await found(buyer)).toHaveLength(1);
});

test("after days away every new property is counted, and a new seller of a known one", async () => {
  const buyer = await t.signIn("Seven rooms");
  const made = await buyer.post("/me/searches", { name: "Large", filters: { bedrooms: "7" } });
  const seller = await t.signIn("Seven rooms seller");
  const first = await make.live(seller, { property: await make.home({ bedrooms: 7 }) });
  await copies(first.offerId, 24);
  for (let day = 0; day < 3; day++) await pass(buyer);
  await alerts();
  // Nobody has answered about alerts yet.
  expect(await found(buyer)).toEqual([]);

  await consent(buyer, true);
  await alerts();
  expect(await found(buyer)).toEqual([25]);

  await make.live(await t.signIn("Second seller"), { role: "broker", propertyId: first.propertyId });
  await pass(buyer);
  await alerts();
  expect((await found(buyer)).sort()).toEqual([1, 25]);

  // Changed filters start from now, so what was there before is not new.
  const changed = await buyer.patch(`/me/searches/${made.body.id}`, { filters: { bedrooms: "6" } });
  expect(changed.body.filters).toEqual({ bedrooms: "6" });
  await pass(buyer);
  await alerts();
  expect(await found(buyer)).toHaveLength(2);
});

test("one run looks at more searches than one group holds", async () => {
  const buyer = await t.signIn("Waiting");
  for (const name of ["Later", "Sooner"]) await buyer.post("/me/searches", { name, filters: { bedrooms: "9" } });
  await consent(buyer, true);
  await t.owner.query(
    "update saved_search set last_sent_at = now() - make_interval(days => case name when 'Sooner' then 9 else 2 end) where account_id = $1",
    [buyer.id],
  );
  // The first group is full with searches that waited longer than "Later".
  await t.owner.query(
    `insert into saved_search (account_id, name, filters, last_sent_at)
     select $1, 'Filler', '{}', now() - interval '5 days' from generate_series(1, 199)`,
    [buyer.id],
  );
  await alerts();
  const { rows } = await t.owner.query(
    "select name, seen_until is not null as looked from saved_search where account_id = $1 and name <> 'Filler' order by name",
    [buyer.id],
  );
  expect(rows).toEqual([
    { name: "Later", looked: true },
    { name: "Sooner", looked: true },
  ]);
  await t.owner.query("delete from saved_search where account_id = $1", [buyer.id]);
});
test("prices and the monthly report are counted, and a second run adds nothing", async () => {
  await make.live(await t.signIn("Priced"));
  for (let i = 0; i < 2; i++) {
    await clock.measurePrices(make.worker);
    await clock.publishTrustReport(make.worker);
  }
  const { items } = (await t.client().get("/trust-report")).body;
  expect(items).toHaveLength(1);
  expect(items[0].figures).toHaveProperty("reportsLate");
  const { rows } = await t.owner.query(
    "select sum(record_count)::int as total from locality_price where month >= date_trunc('month', now())",
  );
  expect(rows[0].total).toBeGreaterThan(0);
});

test("unusual behaviour is shown to a reviewer once, and changes nothing by itself", async () => {
  const [reviewer] = await make.reviewers();
  const twin = await t.signIn("Twin One");
  const other = await t.signIn("Twin Two");
  const same = Buffer.concat([PDF, Buffer.from(`\n%${crypto.randomUUID()}`)]);
  await make.document(twin, "title", same);
  await make.document(other, "title", same);
  await t.owner.query(
    `insert into locality_price (locality_id, month, type, intent, record_count, median_paise_per_sqft)
     select p.locality_id, date_trunc('month', now() at time zone 'Asia/Kolkata')::date, p.type, o.intent, 40, round(o.price_paise / p.area_sqft * 10)
     from offer o join property p on p.id = o.property_id where o.id = $1
     on conflict (locality_id, month, type, intent) do update set record_count = 40, median_paise_per_sqft = excluded.median_paise_per_sqft`,
    [offerId],
  );
  await findSignals(make.worker);
  await findSignals(make.worker);
  const items: Record<string, unknown>[] = [];
  for (let after = ""; ; ) {
    const { body } = await reviewer!.get(`/staff/queues/signals${after}`);
    items.push(...body.items);
    if (!body.next) break;
    after = `?after=${encodeURIComponent(body.next)}`;
  }
  expect(items.filter((item) => item.kind === "same_paper" && item.accountId === twin.id)).toHaveLength(1);
  const odd = items.filter((item) => item.kind === "odd_price" && item.offerId === offerId);
  expect(odd).toHaveLength(1);
  expect((await seller.get(`/offers/${offerId}`)).body.status).toBe("live");
  const seen = { reason: "Family sale, price confirmed" };
  expect((await reviewer!.post(`/staff/signals/${odd[0]!.id as string}/decision`, seen)).status).toBe(200);
  expect((await reviewer!.post(`/staff/signals/${odd[0]!.id as string}/decision`, seen)).body.code).toBe("WRONG_STEP");
});

test("known signals do not fill the limit, so a new one is still found", async () => {
  // The offer of the test above is far below its usual price, and so is each copy.
  await copies(offerId, 500);
  const raised = async () =>
    (await t.owner.query("select count(*)::int as total from fraud_signal where kind = 'odd_price'")).rows[0].total;
  for (let run = 0; run < 3; run++) await findSignals(make.worker);
  const known = await raised();
  expect(known).toBeGreaterThanOrEqual(501);
  const [fresh] = await copies(offerId, 1);
  await findSignals(make.worker);
  expect(await raised()).toBe(known + 1);
  const { rows } = await t.owner.query("select 1 from fraud_signal where offer_id = $1", [fresh]);
  expect(rows).toHaveLength(1);
});

test("messages sent while the worker was away are still looked at", async () => {
  const sender = await t.signIn("Same words");
  const { offerId } = await make.live(sender);
  for (let i = 0; i < 8; i++) {
    const buyer = await t.signIn(`Reader ${i}`);
    const chat = await buyer.post(`/offers/${offerId}/conversations`, {
      message: { id: crypto.randomUUID(), body: "Is it still available?" },
    });
    await sender.post(`/conversations/${chat.body.id}/messages`, {
      id: crypto.randomUUID(),
      body: "Pay the token today to hold this home.",
    });
  }
  await t.owner.query("update message set sent_at = now() - interval '2 days' where sender_id = $1", [sender.id]);
  await t.owner.query(
    `insert into system_run (name, ran_at) values ('signals', now() - interval '3 days')
     on conflict (name) do update set ran_at = excluded.ran_at`,
  );
  await findSignals(make.worker);
  const { rows } = await t.owner.query("select 1 from fraud_signal where kind = 'same_message' and account_id = $1", [
    sender.id,
  ]);
  expect(rows).toHaveLength(1);
  await t.owner.query("delete from system_run where name = 'signals'");
});

test("a disputed property leaves this month and earlier ones, and a month missed is worked out", async () => {
  const locality = (
    await t.owner.query(
      `insert into locality (official_code, state_code, district, name_en, latitude, longitude, radius_km, search_keys)
       values ('clock-prices', 'CG', 'Raipur', 'clock-prices', 21.9, 82.6, 5, 'clock-prices') returning id`,
    )
  ).rows[0].id;
  const offers: string[] = [];
  for (const [i, price] of [10_000_000, 30_000_000].entries()) {
    const property = await make.home({ localityId: locality, latitude: 21.9 + i * 0.002, longitude: 82.6 });
    const seller = await t.signIn(`Priced seller ${i}`);
    offers.push((await make.live(seller, { property, terms: { pricePaise: price } })).offerId);
  }
  await t.owner.query(
    `insert into offer_event (offer_id, to_status, recorded_at) select unnest($1::uuid[]), 'live', now() - interval '100 days'`,
    [offers],
  );
  await t.owner.query(
    `insert into price_history (offer_id, price_paise, recorded_at)
     select id, price_paise, now() - interval '100 days' from offer where id = any($1::uuid[])`,
    [offers],
  );
  const monthsAgo = (months: number) =>
    `(date_trunc('month', now() at time zone 'Asia/Kolkata') - interval '${months} months')::date`;
  await t.owner.query(`insert into locality_price values ($1, ${monthsAgo(2)}, 'home', 'sale', 2, 1)`, [locality]);
  const counted = async (months: number) =>
    (
      await t.owner.query(
        `select record_count from locality_price where locality_id = $1 and month = ${monthsAgo(months)}`,
        [locality],
      )
    ).rows[0]?.record_count;

  await clock.measurePrices(make.worker);
  expect(await counted(0)).toBe(2);
  expect(await counted(1)).toBeUndefined();

  // The worker was last here before this month began.
  await t.owner.query(
    `insert into system_run (name, ran_at) values ('prices', ${monthsAgo(0)} - interval '2 days')
     on conflict (name) do update set ran_at = excluded.ran_at`,
  );
  await clock.measurePrices(make.worker);
  expect(await counted(1)).toBe(2);
  await t.owner.query("delete from system_run where name = 'prices'");

  await t.owner.query(
    "update property set status = 'frozen' where id = (select property_id from offer where id = $1)",
    [offers[1]],
  );
  await clock.measurePrices(make.worker);
  for (const months of [0, 1, 2]) expect(await counted(months)).toBe(1);
});

test("the trust report counts appeals, removals and bans on their own", async () => {
  const running = async () => {
    await clock.publishTrustReport(make.worker);
    return (await t.client().get("/trust-report")).body.running.figures as Record<string, number | null>;
  };
  const before = await running();
  for (const figure of ["fakeListingRate", "medianHoursToFirstAnswer", "medianHoursToRefund"])
    expect(before).toHaveProperty(figure);
  const [first] = await make.reviewers();

  const removed = await t.signIn("Removed seller");
  const one = await make.live(removed);
  await first!.post(`/staff/offers/${one.offerId}/decision`, { action: "remove", reason: "The home does not exist" });
  await removed.post(`/offers/${one.offerId}/appeal`, { reason: "The home is there, please look again" });

  const banned = await t.signIn("Banned seller");
  await make.live(banned);
  const asked = await first!.post(`/staff/accounts/${banned.id}/action`, { action: "suspend", reason: "Many fakes" });
  const second = await make.staffMember("admin");
  if (env.STAFF_PASSKEY === "on") await make.passkeySession(second);
  await second.post(`/staff/approvals/${asked.body.id}`, { decision: "approved" });

  const after = await running();
  const more = (figure: string) => Number(after[figure]) - Number(before[figure]);
  expect(more("offersRemoved")).toBe(1);
  expect(more("offersRemovedByBan")).toBe(1);
  expect(more("accountsBanned")).toBe(1);
  expect(more("appeals")).toBe(1);
  expect(more("reports")).toBe(0);
  expect(more("reportsUpheld")).toBe(0);
});

test("a month the worker missed the end of is published when it returns", async () => {
  await t.owner.query(
    `insert into trust_report (month, figures, method)
     values ((date_trunc('month', now() at time zone 'Asia/Kolkata') - interval '2 months')::date, '{}', 'so far')`,
  );
  await clock.publishTrustReport(make.worker);
  const { rows } = await t.owner.query("select count(*)::int as total from trust_report where published_at is null");
  expect(rows[0].total).toBe(1);
});
