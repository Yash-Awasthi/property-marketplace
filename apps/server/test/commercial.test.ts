import { afterAll, beforeAll, expect, test } from "vitest";
import { startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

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

const FACTS = {
  areaKind: "super_built_up",
  carpetSqft: 1000,
  builtUpSqft: 1200,
  floorPlateSqft: 4000,
  powerKw: 12.5,
  lifts: 2,
  parking: 3,
  fireApproval: false,
  fitOut: "warm_shell",
  formerUse: "clinic",
};
const shop = async (details: object) => ({
  ...(await make.home()),
  type: "commercial_unit",
  bedrooms: undefined,
  area: { value: 1500, unit: "sqft" },
  identity: { building: "Arcade", unit: "12" },
  details,
});

test("a shop to let shows every fact and term of its seller", async () => {
  const seller = await t.signIn("Shop owner");
  const { offerId, propertyId } = await make.live(seller, { intent: "rent", property: await shop(FACTS) });
  const before = (await t.client().get(`/properties/${propertyId}`)).body;
  expect(before.details).toMatchObject(FACTS);
  expect(before.sellers[0]).toMatchObject({ lockInMonths: null, yearlyIncreasePercent: null });

  const terms = { lockInMonths: 36, yearlyIncreasePercent: 5.255 };
  const saved = await seller.patch(`/offers/${offerId}`, terms, await make.version(offerId));
  expect(saved.status).toBe(200);
  const after = (await t.client().get(`/properties/${propertyId}`)).body;
  expect(after.sellers[0]).toMatchObject({ lockInMonths: 36, yearlyIncreasePercent: 5.26 });
});

test("the carpet area is not more than the built-up area", async () => {
  const seller = await t.signIn("Careless owner");
  const refused = await seller.post("/properties/match", await shop({ carpetSqft: 1300, builtUpSqft: 1200 }));
  expect(refused.body.problems["details.carpetSqft"]).toEqual({ code: "too_large", values: { most: 1200 } });
});
