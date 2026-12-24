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

const checkedSeller = async () => {
  const seller = await t.signIn("Seller");
  await make.verify(seller);
  return seller;
};

test("search engines get public properties only, and never the demonstration ones", async () => {
  const seller = await checkedSeller();
  const { propertyId, offerId } = await make.live(seller);
  const listed = async () => (await t.client().get("/sitemap")).body.items.map((item: { id: string }) => item.id);
  expect(await listed()).toContain(propertyId);
  await t.owner.query(`update property set details = details || '{"demonstration": true}' where id = $1`, [propertyId]);
  expect(await listed()).not.toContain(propertyId);
  await t.owner.query("update property set details = details - 'demonstration' where id = $1", [propertyId]);
  await seller.post(`/offers/${offerId}/close`, { reason: "sold" });
  expect(await listed()).not.toContain(propertyId);
});
