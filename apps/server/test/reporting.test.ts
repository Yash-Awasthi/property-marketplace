import { afterAll, beforeAll, expect, test } from "vitest";
import { connect, type Db } from "../src/db.ts";
import { env } from "../src/env.ts";
import { countMonths, type Figure, safe } from "../src/reporting.ts";
import { switches } from "../src/settings.ts";
import { startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let worker: Db;
let sellerId: string;
let propertyId: string;

const rows = async (text: string, values: unknown[] = []) => (await t.owner.query(text, values)).rows;
/** Copies of the one seller and their listing, published in the middle of last month, two hours after the start. */
const copies = (count: number, type: string) =>
  t.owner.query(
    `with n as (select uuidv7() as account_id, uuidv7() as property_id, uuidv7() as offer_id from generate_series(1, $1)),
      people as (insert into account select (jsonb_populate_record(a, jsonb_build_object('id', n.account_id, 'phone_hash', '\\x' || md5(n.account_id::text)))).* from account a, n where a.id = $2 returning id),
      places as (insert into property select (jsonb_populate_record(p, jsonb_build_object('id', n.property_id, 'type', $4::text))).*
        from property p, n where p.id = $3 returning id)
     insert into offer select (jsonb_populate_record(o, jsonb_build_object('id', n.offer_id, 'property_id', n.property_id, 'seller_id', n.account_id,
        'created_at', date_trunc('month', now()) - interval '10 days 2 hours', 'published_at', date_trunc('month', now()) - interval '10 days'))).*
     from offer o, n where o.property_id = $3`,
    [count, sellerId, propertyId, type],
  );

beforeAll(async () => {
  t = await startTest();
  worker = connect(env.WORKER_DATABASE_URL, 2);
  const seller = await t.signIn("Seller");
  sellerId = seller.id;
  propertyId = (await maker(t).live(seller)).propertyId;
});
afterAll(async () => {
  await worker.destroy();
  await t.stop();
});

const one = (by: Figure["by"], name: string, people: number): Figure => ({
  figure: "offers",
  by,
  name,
  value: people,
  people,
});

test("what stands for few people is left out, and cannot be worked out from the rest", () => {
  const all = one("all", "", 60);
  const names = (...list: Figure[]) => safe([all, ...list]).map((item) => item.name);
  expect(names(one("city", "A", 30), one("city", "B", 21))).toEqual(["", "B", "A"]);
  // A total less A and B would tell C.
  expect(names(one("city", "A", 30), one("city", "B", 21), one("city", "C", 9))).toEqual(["", "A"]);
  expect(names(one("city", "A", 51), one("city", "C", 9))).toEqual([""]);
  expect(safe([one("all", "", 9)])).toEqual([]);
});

test("nothing is kept for nine people, and ten give figures by city and type", async () => {
  const month = () =>
    rows("select figure, city, type, value::float8 as value, people from report_figure order by figure, city, type");
  // Past the days we wait, whatever today is.
  const due = (await rows("select extract(day from now() at time zone 'Asia/Kolkata') > 3 as due"))[0].due;
  await copies(9, "flat");
  await countMonths(worker);
  expect(await month()).toEqual([]);
  if (!due) return;
  await copies(12, "plot");
  await countMonths(worker);
  const kept = await month();
  // The 9 flats are left out, and the 12 plots with them.
  expect(kept.filter((row) => row.type)).toEqual([]);
  expect(kept.find((row) => row.figure === "offers" && !row.city)).toMatchObject({ value: 21, people: 21 });
  expect(kept.find((row) => row.figure === "hours_to_publish" && row.city)).toMatchObject({ value: 2, people: 21 });

  await copies(12, "flat");
  await countMonths(worker);
  expect(await month()).toEqual(kept);
});

test("only an admin reads them, and the switch closes them", async () => {
  const admin = await t.signIn("Boss");
  const reviewer = await t.signIn("Reviewer");
  await t.makeStaff(admin.id, "admin");
  await t.makeStaff(reviewer.id, "reviewer");
  expect((await reviewer.get("/staff/figures")).status).toBe(403);
  expect((await admin.get("/staff/figures")).body.least).toBe(10);
  Object.assign(switches, { figures: false });
  try {
    expect((await admin.get("/staff/figures")).body.code).toBe("SWITCHED_OFF");
  } finally {
    Object.assign(switches, { figures: true });
  }
});
