import { afterAll, beforeAll, expect, test } from "vitest";
import { tellSavedChanges } from "../src/clock/saved.ts";
import { switches } from "../src/settings.ts";
import { startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let spot: { localityId: string; latitude: number; longitude: number };
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  spot = await make.spot();
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const LAKH = 100_000_00;
let steps = 0;
/** A live home a little to the north of the last one, so that none is taken for another. */
async function home(price: number, areaSqft: number, more: object = {}) {
  const seller = await t.signIn(`Seller ${++steps}`);
  const at = { ...spot, latitude: spot.latitude + steps * 0.003 };
  const property = { ...(await make.home(at)), area: { value: areaSqft, unit: "sqft" }, bedrooms: 3, ...more };
  const made = await make.live(seller, { property, terms: { pricePaise: price } });
  return { ...made, seller };
}

let homes: Record<"mine" | "close" | "dearer" | "far" | "hidden", Awaited<ReturnType<typeof home>>>;
beforeAll(async () => {
  const [mine, close, dearer, far, hidden] = await Promise.all([
    home(50 * LAKH, 1000),
    home(51 * LAKH, 1010),
    home(62 * LAKH, 1250),
    home(90 * LAKH, 1000),
    home(50 * LAKH, 1000),
  ]);
  homes = { mine: mine!, close: close!, dearer: dearer!, far: far!, hidden: hidden! };
});

test("similar homes are close in place, size and price, with the reason, and never a hidden one", async () => {
  const { mine, close, dearer, far, hidden } = homes;
  await hidden.seller.post(`/offers/${hidden.offerId}/close`, { reason: "withdrawn" });

  const ask = async () => (await t.client().get(`/properties/${mine.propertyId}/similar`)).body;
  const { intent, items } = await ask();
  expect(intent).toBe("sale");
  const ids = items.map((item: { id: string }) => item.id);
  expect(ids).toEqual([close.propertyId, dearer.propertyId]);
  expect(ids).not.toContain(far.propertyId);
  expect(items[0].why).toEqual({ km: 0, areaPercent: 1, pricePercent: 2, sameBedrooms: true });
  expect(items[0]).not.toHaveProperty("difference");

  // Payment has no influence: a paid campaign for the second one changes nothing.
  await t.owner.query(
    `insert into campaign (account_id, offer_id, is_project, area, budget_paise, status, starts_at, ends_at)
     select seller_id, id, false, '{}', 100000000, 'running', now() - interval '1 day', now() + interval '9 days' from offer where id = $1`,
    [dearer.offerId],
  );
  expect((await ask()).items.map((item: { id: string }) => item.id)).toEqual(ids);

  switches.similarHomes = false;
  try {
    expect((await ask()).items).toEqual([]);
  } finally {
    switches.similarHomes = true;
  }
});

test("a saved property tells of a lower price once, and not of one that went up and down", async () => {
  const mine = await home(40 * LAKH, 900);
  const buyer = await t.signIn("Careful buyer");
  await buyer.put(`/me/saved/${mine.propertyId}`);
  await buyer.post("/me/consents", { purpose: "alerts", given: true });
  const price = (paise: number, age = "0 hours") =>
    t.owner.query("update offer set price_paise = $2, updated_at = now() - $3::interval where id = $1", [
      mine.offerId,
      paise,
      age,
    ]);
  const told = async (template: string) =>
    Number(
      (
        await t.owner.query(
          "select count(*) from notification where account_id = $1 and template = $2 and channel = 'site'",
          [buyer.id, template],
        )
      ).rows[0].count,
    );
  const run = async () => {
    await tellSavedChanges(make.worker);
    return told("saved_cheaper");
  };

  expect(await run()).toBe(0);
  await price(44 * LAKH);
  expect(await run()).toBe(0);
  await price(40 * LAKH);
  expect(await run()).toBe(0);
  await price(39.9 * LAKH);
  expect(await run()).toBe(0);
  await price(36 * LAKH);
  expect(await run()).toBe(1);
  expect(await run()).toBe(1);

  await t.owner.query("update offer set status = 'closed', updated_at = now() - interval '2 days' where id = $1", [
    mine.offerId,
  ]);
  await run();
  expect(await told("saved_back")).toBe(0);
  await t.owner.query("update offer set status = 'live', updated_at = now() where id = $1", [mine.offerId]);
  await run();
  expect(await told("saved_back")).toBe(1);
});
