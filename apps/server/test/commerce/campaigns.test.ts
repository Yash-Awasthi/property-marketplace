import { afterAll, beforeAll, expect, test } from "vitest";
import { stopUnregistered } from "../../src/advert-views.ts";
import { numberKey } from "../../src/names.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let seller: Awaited<ReturnType<Test["signIn"]>>;
let id: string;
let localityId: string;
let propertyId: string;

const BROWSER = { "user-agent": "Mozilla/5.0 (Linux; Android 14)" };
const row = async (text: string, values: unknown[] = []) => (await t.owner.query(text, values)).rows[0];
const search = async (query = "") => (await t.client().get(`/search?locality=${localityId}${query}`)).body;
const seen = (who: Client, token: string, headers: Record<string, string> = BROWSER) =>
  who.post(`/adverts/${id}/seen`, { token }, headers);
const spent = async () => (await row("select spent_paise::int as spent from campaign where id = $1", [id])).spent;
/** As a visitor without an account from one address. */
const visit = (token: string, agent: string, address = "203.0.113.7") =>
  t.app.inject({
    method: "POST",
    url: `/v1/adverts/${id}/seen`,
    remoteAddress: address,
    headers: { "user-agent": agent, "content-type": "application/json" },
    payload: { token },
  });

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  const admin = await t.signIn("Admin");
  await t.makeStaff(admin.id, "admin");
  await admin.put("/staff/features/advertising", { enabled: true, reason: "Testing adverts" });
  seller = await t.signIn("Shree Homes");
  const made = await make.live(seller, { property: await make.home(await make.spot("Saddu")) });
  propertyId = made.propertyId;
  localityId = (await make.place("Saddu")).id;
  await make.live(await t.signIn("Another seller"), { property: await make.home(await make.spot("Saddu")) });
  const campaign = await seller.post("/campaigns", {
    offerId: made.offerId,
    localities: [localityId],
    budgetPaise: 100_00,
    dailyPaise: 10_00,
    startsAt: new Date(Date.now() - 1000).toISOString(),
    endsAt: new Date(Date.now() + 86_400_000).toISOString(),
  });
  id = campaign.body.id;
  await t.owner.query("update campaign set status = 'running' where id = $1", [id]);
});
afterAll(() => t.stop());

test("an advert names an office only once its registration was checked", async () => {
  const { id: office } = await row(
    "insert into organisation (name, kind, created_by) values ('Invented Bank Homes', 'builder', $1) returning id",
    [seller.id],
  );
  await t.owner.query("update offer set organisation_id = $2 where property_id = $1", [propertyId, office]);
  expect((await search()).advert.advertiser).toBe("Shree Homes");
  await t.owner.query(
    `insert into verification (account_id, organisation_id, kind, provider, result, checked_at, expires_at)
     values ($1, $2, 'business', 'document_review', 'passed', now(), now() + interval '1 year')`,
    [seller.id, office],
  );
  expect((await search()).advert.advertiser).toBe("Invented Bank Homes");
  await t.owner.query("update offer set organisation_id = null where property_id = $1", [propertyId]);
});

test("the results are the same with and without the advert", async () => {
  const { advert, ...withAdvert } = await search();
  expect(advert).toMatchObject({ propertyId, advertiser: "Shree Homes", why: "place" });
  await t.owner.query("update campaign set status = 'paused' where id = $1", [id]);
  const { advert: none, ...without } = await search();
  await t.owner.query("update campaign set status = 'running' where id = $1", [id]);
  expect(none).toBeNull();
  expect(withAdvert).toEqual(without);
  expect(withAdvert.total).toBe(2);
});

test("every filter of the search holds for the advert", async () => {
  const { pricePaise } = (await search()).advert;
  expect((await search(`&maxPrice=${pricePaise - 1}`)).advert).toBeNull();
  expect((await search(`&maxPrice=${pricePaise}`)).advert).not.toBeNull();
  expect((await search("&type=farmland")).advert).toBeNull();
  expect((await search("&intent=rent")).advert).toBeNull();
});

test("loads cost nothing, and a robot that loads and reports without end counts at most once", async () => {
  for (let i = 0; i < 30; i++) await search();
  expect(await spent()).toBe(0);
  const { token } = (await search()).advert;
  for (let i = 0; i < 20; i++) expect((await visit(token, "Googlebot/2.1")).statusCode).toBe(204);
  expect(await spent()).toBe(0);
  for (let i = 0; i < 100; i++) await visit(token, `Mozilla/5.0 (Phone model ${i})`);
  expect(await spent()).toBe(10);
  // One household has many IPv6 addresses.
  await visit(token, "Mozilla/5.0", "2001:db8:1:2::1");
  await visit(token, "Mozilla/5.0", "2001:db8:1:2:aaaa::9");
  expect(await spent()).toBe(20);
});

test("a person counts once a day, the advertiser never, and an invented mark never", async () => {
  const before = await spent();
  const { token } = (await search()).advert;
  const buyer = await t.signIn("Buyer");
  await Promise.all([seen(buyer, token), seen(buyer, token), seen(buyer, token)]);
  await seen(seller, token);
  await seen(await t.signIn("Forger"), "0".repeat(32));
  expect(await spent()).toBe(before + 10);
  const [mine] = (await seller.get("/campaigns")).body.items;
  expect(mine).toMatchObject({ views: 3, spentTodayPaise: 30, dailyPaise: 1000 });
});

test("the limit of a day holds, and the next day the advert is back", async () => {
  const { token } = (await search()).advert;
  await t.owner.query("update campaign_day set spent_paise = 995 where campaign_id = $1", [id]);
  expect((await search()).advert).toBeNull();
  const before = await spent();
  await seen(await t.signIn("Too late today"), token);
  expect(await spent()).toBe(before);
  await t.owner.query("update campaign_day set day = day - 1 where campaign_id = $1", [id]);
  expect((await search()).advert).not.toBeNull();
});

test("a registration that ends stops the advert at once, and a new one starts it again", async () => {
  const add = (days: number) =>
    row(
      `insert into verification (account_id, kind, provider, result, reference, checked_at, expires_at)
       values ($1, 'rera_project', 'test', 'passed', 'PCGRERA' || $2::int, now(), now() + make_interval(days => $2::int)) returning id`,
      [seller.id, days],
    );
  for (const days of [1, 300]) {
    await row(
      `insert into property_identity (key, property_id, kind) values ('rera_project|cg|' || $1, $2, 'rera_project') returning key`,
      [numberKey(`PCGRERA${days}`), propertyId],
    );
  }
  const { id: old } = await add(1);
  await t.owner.query("update campaign set is_project = true, rera_verification_id = $2 where id = $1", [id, old]);
  expect((await search()).advert).not.toBeNull();
  await stopUnregistered(make.worker);
  expect((await row("select status from campaign where id = $1", [id])).status).toBe("running");
  await t.owner.query("update verification set expires_at = now() - interval '1 minute' where id = $1", [old]);
  expect((await search()).advert).toBeNull();
  await stopUnregistered(make.worker);
  expect(await row("select status, paused_reason from campaign where id = $1", [id])).toEqual({
    status: "paused",
    paused_reason: "registration_ended",
  });
  expect((await seller.patch(`/campaigns/${id}`, { status: "running" })).body.code).toBe("RERA_NEEDED");
  // The registration of another project does not count.
  await add(77);
  expect((await seller.patch(`/campaigns/${id}`, { status: "running" })).body.code).toBe("RERA_NEEDED");
  await add(300);
  expect((await seller.patch(`/campaigns/${id}`, { status: "running" })).status).toBe(200);
  expect((await search()).advert).not.toBeNull();
});

test("the dates of an advert are compared as times, and one that is over is refused", async () => {
  const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const { offer_id: offerId } = await row("select offer_id from campaign where id = $1", [id]);
  const ask = async (startsAt: string, endsAt: string) =>
    (await seller.post("/campaigns", { offerId, localities: [localityId], budgetPaise: 100_00, startsAt, endsAt }))
      .status;
  // As text the second one is the later of the two.
  expect(await ask(`${day}T10:00:00.500Z`, `${day}T10:00:00Z`)).toBe(400);
  expect(await ask("2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z")).toBe(400);
});
