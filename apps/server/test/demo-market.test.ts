import { afterAll, beforeAll, expect, test } from "vitest";
import { addDemo } from "../src/demo.ts";
import { addMarket, freshen } from "../src/demo-market.ts";
import { env } from "../src/env.ts";
import { startTest, type Test } from "./help.ts";
import { DATABASE, PORT } from "./setup.ts";

const OWNER = `postgres://owner:dev-only@localhost:${PORT}/${DATABASE}`;
let t: Test;
beforeAll(async () => {
  t = await startTest();
  await addDemo(OWNER, env.FILES_DIR);
  await addMarket(OWNER, env.FILES_DIR, 0.05);
}, 120_000);
afterAll(() => t.stop());

const count = async (what: string) => (await t.owner.query(`select count(*)::int as n from ${what}`)).rows[0].n;

test("the market to show has every kind of page, is marked as invented and is added once", async () => {
  expect(await count("property where not details ? 'demonstration'")).toBe(0);
  expect(await count("property where typed_address like 'Demonstration%'")).toBe(0);
  for (const type of ["pg", "project"]) {
    const { rows } = await t.owner.query(
      "select p.id from property p join property_identity i on i.property_id = p.id where p.type = $1 and i.key like 'market|%' limit 1",
      [type],
    );
    const page = await t.app.inject(`/v1/properties/${rows[0].id}`);
    expect(page.statusCode).toBe(200);
    expect(page.json().sellers).not.toHaveLength(0);
  }
  const { rows: verified } = await t.owner.query(
    "select c.deals, c.by_paper from (select distinct seller_id from deal) d, confirmed_deals(d.seller_id) c",
  );
  expect(verified).toHaveLength(4);
  for (const seller of verified) expect(seller).toEqual({ deals: 3, by_paper: true });

  const before = await count("offer");
  await addMarket(OWNER, env.FILES_DIR, 0.05);
  expect(await count("offer")).toBe(before);
});

test("its listings do not end because nobody confirmed them", async () => {
  await t.owner.query("update offer set availability_confirmed_at = now() - interval '20 days' where status = 'live'");
  await freshen(OWNER);
  expect(await count("offer where status = 'live' and availability_confirmed_at < now() - interval '1 day'")).toBe(0);
});
