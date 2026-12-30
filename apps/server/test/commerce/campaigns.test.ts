import { afterAll, beforeAll, expect, test } from "vitest";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let owner: Awaited<ReturnType<Test["signIn"]>>;
let id: string;
let localityId: string;

const BROWSER = { "user-agent": "Mozilla/5.0 (Linux; Android 14)" };
const row = async (text: string, values: unknown[] = []) => (await t.owner.query(text, values)).rows[0];
const look = async () => (await t.client().get(`/local-adverts?locality=${localityId}`)).body.items[0];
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
  owner = await t.signIn("Shree Movers");
  const business = await owner.put("/me/business", {
    name: "Shree Movers",
    category: "movers",
    about: "We move homes inside the city.",
  });
  await admin.post(`/staff/businesses/${business.body.id}/decision`, {
    approve: true,
    reason: "A real business",
    seen: (await row("select updated_at as seen from business where id = $1", [business.body.id])).seen,
  });
  const place = await row("select id, latitude, longitude from locality where name_en = 'Saddu'");
  localityId = place.id;
  const made = await owner.post("/me/business/adverts", {
    headline: "We move your home",
    body: "Packed in the morning, there in the evening.",
    opens: "page",
    pays: "views",
    areas: [{ name: "Saddu", latitude: place.latitude, longitude: place.longitude, km: 3 }],
    budgetPaise: 100_00,
    dailyPaise: 10_00,
    startsAt: new Date(Date.now() - 1000).toISOString(),
    endsAt: new Date(Date.now() + 86_400_000).toISOString(),
  });
  id = made.body.id;
  await t.owner.query("update campaign set status = 'running' where id = $1", [id]);
});
afterAll(() => t.stop());

test("loads cost nothing, and a robot that loads and reports without end counts at most once", async () => {
  for (let i = 0; i < 30; i++) await look();
  expect(await spent()).toBe(0);
  const { token } = await look();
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
  const { token } = await look();
  const buyer = await t.signIn("Buyer");
  await Promise.all([seen(buyer, token), seen(buyer, token), seen(buyer, token)]);
  await seen(owner, token);
  await seen(await t.signIn("Forger"), "0".repeat(32));
  expect(await spent()).toBe(before + 10);
  const [mine] = (await owner.get("/campaigns")).body.items;
  expect(mine).toMatchObject({ views: 3, spentTodayPaise: 30, dailyPaise: 1000 });
});

test("the limit of a day holds, and the next day the advert is back", async () => {
  const { token } = await look();
  await t.owner.query("update campaign_day set spent_paise = 995 where campaign_id = $1", [id]);
  expect(await look()).toBeUndefined();
  const before = await spent();
  await seen(await t.signIn("Too late today"), token);
  expect(await spent()).toBe(before);
  await t.owner.query("update campaign_day set day = day - 1 where campaign_id = $1", [id]);
  expect(await look()).toBeDefined();
});

test("eight people at once never spend more than the budget", async () => {
  const { token } = await look();
  const before = await spent();
  await t.owner.query("update campaign set budget_paise = spent_paise + 30 where id = $1", [id]);
  const people = await Promise.all(Array.from({ length: 8 }, (_, i) => t.signIn(`Onlooker ${i}`)));
  await Promise.all(people.map((who) => seen(who, token)));
  expect(await spent()).toBe(before + 30);
  expect(await look()).toBeUndefined();
});

test("an advert for a property from before is not started again, only ended", async () => {
  const seller = await t.signIn("Seller");
  const { offerId } = await make.live(seller, { property: await make.home(await make.spot("Saddu")) });
  const { id: old } = await row(
    `insert into campaign (account_id, offer_id, is_project, area, budget_paise, status, starts_at, ends_at)
     values ($1, $2, false, '{}', 10000, 'paused', now(), now() + interval '9 days') returning id`,
    [seller.id, offerId],
  );
  expect((await seller.patch(`/campaigns/${old}`, { status: "running" })).body.code).toBe("WRONG_STEP");
  expect((await seller.patch(`/campaigns/${old}`, { status: "ended" })).status).toBe(200);
});
