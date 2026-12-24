import { afterAll, beforeAll, expect, test } from "vitest";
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

test("a second seller of the same khasra joins the existing property", async () => {
  const first = await t.signIn("First");
  const second = await t.signIn("Second");
  const a = await first.post("/offers", { intent: "sale", sellerRole: "owner", property: await make.plot("148/1") });
  const input = await make.plot("१४८ / १");
  expect((await second.post("/properties/match", input)).body).toMatchObject({
    result: "same",
    property: { id: a.body.propertyId },
  });
  const b = await second.post("/offers", { intent: "sale", sellerRole: "owner", property: input });
  expect(b.body).toMatchObject({ joined: true, propertyId: a.body.propertyId });
  const again = await second.post("/offers", { intent: "sale", sellerRole: "owner", property: input });
  expect(again).toMatchObject({ status: 409, body: { code: "ALREADY_LISTED", offerId: b.body.id } });
});

test("twenty people submitting one khasra at once make one property", async () => {
  const people = await Promise.all(Array.from({ length: 20 }, (_, i) => t.signIn(`Seller ${i}`)));
  const property = await make.plot("777/3");
  const replies = await Promise.all(
    people.map((person) => person.post("/offers", { intent: "sale", sellerRole: "owner", property })),
  );
  expect(replies.every((reply) => reply.status === 201)).toBe(true);
  expect(new Set(replies.map((reply) => reply.body.propertyId)).size).toBe(1);
});

test("one person pressing the button many times makes one offer", async () => {
  const person = await t.signIn("Impatient");
  const property = await make.home();
  const replies = await Promise.all(
    Array.from({ length: 8 }, () => person.post("/offers", { intent: "sale", sellerRole: "owner", property })),
  );
  expect(replies.filter((reply) => reply.status === 201)).toHaveLength(1);
});

test("two flats in one tower are different properties", async () => {
  const seller = await t.signIn("Tower");
  const at = await make.spot();
  const flat = (unit: string) => ({
    type: "flat",
    ...at,
    typedAddress: "Maruti Residency, Shankar Nagar, Raipur",
    pinCode: "492007",
    locationFrom: "map",
    area: { value: 1100, unit: "sqft" },
    bedrooms: 2,
    identity: { building: "Maruti Residency", tower: "A", floor: "3", unit },
  });
  const a = await seller.post("/offers", { intent: "sale", sellerRole: "owner", property: flat("301") });
  const b = await seller.post("/offers", { intent: "sale", sellerRole: "owner", property: flat("302") });
  expect([a.status, b.status]).toEqual([201, 201]);
  expect(a.body.propertyId).not.toBe(b.body.propertyId);
  const shown = await seller.post("/offers", {
    intent: "sale",
    sellerRole: "owner",
    property: { ...flat("303"), typedAddress: "Flat no 303, Maruti Residency, Raipur" },
  });
  expect(Object.keys(shown.body.fields)).toEqual(["property.typedAddress"]);
});

test("two parts of one khasra that overlap are asked about, and separate parts are not", async () => {
  const seller = await t.signIn("Parts");
  const { localityId, latitude: y, longitude: x } = await make.spot();
  const part = async (from: number, to: number, plot: string) =>
    make.plot("512/2", {
      localityId,
      latitude: y,
      longitude: x + (from + to) / 2,
      boundary: [
        [x + from, y - 0.0002],
        [x + to, y - 0.0002],
        [x + to, y + 0.0002],
        [x + from, y + 0.0002],
      ],
      details: { partOfKhasra: true },
      identity: { khasra: "512/2", plot },
    });
  const send = async (property: object) => seller.post("/offers", { intent: "sale", sellerRole: "owner", property });
  expect((await send(await part(0, 0.0004, "1"))).status).toBe(201);
  expect((await send(await part(0.0004, 0.0008, "2"))).status).toBe(201);
  expect((await send(await part(0.0002, 0.0006, "3"))).body.code).toBe("POSSIBLE_MATCH");
});

test("a pin far from its place is refused, and one a little outside goes to review", async () => {
  const seller = await t.signIn("Pin");
  const at = await make.place();
  const odisha = await seller.post("/offers", {
    intent: "sale",
    sellerRole: "owner",
    property: await make.home({ latitude: 20.2961, longitude: 85.8245 }),
  });
  expect(odisha.body.code).toBe("PIN_FAR");
  const outside = await make.live(seller, { property: await make.home({ latitude: at.latitude + 0.05 }) });
  expect(outside.status).toBe("checking");
  expect(checkOf((await seller.get(`/offers/${outside.offerId}`)).body, "location").reason).toBe("far_from_place");
  const [reviewer] = await make.reviewers();
  const done = await reviewer.post(`/staff/offers/${outside.offerId}/decision`, {
    check: "location",
    result: "passed",
    reason: "New colony beyond the old limit",
  });
  expect(done.body.status).toBe("live");
});
