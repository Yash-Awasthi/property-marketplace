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
  const a = await first.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.plot("148/1"),
  });
  const input = await make.plot("१४८ / १");
  // The first offer is a draft, so a stranger learns nothing but that it exists.
  expect((await second.post("/properties/match", input)).body).toEqual({ result: "same" });
  const b = await second.post("/offers", { publicPlace: "1", intent: "sale", sellerRole: "owner", property: input });
  expect(b.body).toMatchObject({ joined: true, propertyId: a.body.propertyId });
  const again = await second.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: input,
  });
  expect(again).toMatchObject({ status: 409, body: { code: "ALREADY_LISTED", offerId: b.body.id } });
});

test("twenty people submitting one khasra at once make one property", async () => {
  const people = await Promise.all(Array.from({ length: 20 }, (_, i) => t.signIn(`Seller ${i}`)));
  const property = await make.plot("777/3");
  const replies = await Promise.all(
    people.map((person) => person.post("/offers", { publicPlace: "1", intent: "sale", sellerRole: "owner", property })),
  );
  expect(replies.every((reply) => reply.status === 201)).toBe(true);
  expect(new Set(replies.map((reply) => reply.body.propertyId)).size).toBe(1);
});

test("one person pressing the button many times makes one offer", async () => {
  const person = await t.signIn("Impatient");
  const property = await make.home();
  const replies = await Promise.all(
    Array.from({ length: 8 }, () =>
      person.post("/offers", { publicPlace: "1", intent: "sale", sellerRole: "owner", property }),
    ),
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
  const a = await seller.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: flat("301"),
  });
  const b = await seller.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: flat("302"),
  });
  expect([a.status, b.status]).toEqual([201, 201]);
  expect(a.body.propertyId).not.toBe(b.body.propertyId);
  const shown = await seller.post("/offers", {
    publicPlace: "1",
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
  const send = async (property: object) =>
    seller.post("/offers", { publicPlace: "1", intent: "sale", sellerRole: "owner", property });
  expect((await send(await part(0, 0.0004, "1"))).status).toBe(201);
  expect((await send(await part(0.0004, 0.0008, "2"))).status).toBe(201);
  expect((await send(await part(0.0002, 0.0006, "3"))).body.code).toBe("POSSIBLE_MATCH");
});

test("a pin far from its place is refused, and one a little outside goes to review", async () => {
  const seller = await t.signIn("Pin");
  const at = await make.place();
  const odisha = await seller.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home({ latitude: 20.2961, longitude: 85.8245 }),
  });
  expect(odisha.body.code).toBe("PIN_FAR");
  const outside = await make.live(seller, { property: await make.home({ latitude: at.latitude + 0.05 }) });
  expect(outside.status).toBe("checking");
  expect(checkOf((await seller.get(`/offers/${outside.offerId}`)).body, "location").reason).toBe("far_from_place");
  const done = await make.decideCheck(outside.offerId, "location");
  expect(done.body.status).toBe("live");
});

const offerOf = (property: object, more: object = {}) => ({
  publicPlace: "1",
  intent: "sale",
  sellerRole: "owner",
  property,
  ...more,
});

test("a possible match with a draft tells that it exists and nothing about it", async () => {
  const [first, second] = [await t.signIn("Draft"), await t.signIn("Curious")];
  const at = await make.spot();
  await first.post("/offers", offerOf(await make.plot("640/1", { ...at, identity: { khasra: "640/1", plot: "3" } })));
  const reply = await second.post("/properties/match", await make.plot("640/1", at));
  expect(reply.body).toEqual({ result: "possible", candidates: [], hidden: 1 });
  const refused = await second.post("/offers", offerOf(await make.plot("640/1", at)));
  expect(refused.body).toMatchObject({ code: "POSSIBLE_MATCH", candidates: [], hidden: 1 });
  expect(JSON.stringify(refused.body)).not.toMatch(/typedAddress|latitude|"id"/);
});

test("a flat without its tower, like one nobody can see yet, waits for a reviewer without a question", async () => {
  const seller = await t.signIn("Tower unknown");
  const flat = (identity: object, spot: object) => ({
    type: "flat",
    ...spot,
    typedAddress: "Ganga Heights, Shankar Nagar, Raipur",
    pinCode: "492007",
    locationFrom: "map",
    area: { value: 1100, unit: "sqft" },
    identity: { building: "Ganga Heights", unit: "1201", ...identity },
  });
  // The pins are far apart and the areas may differ: the number of the flat is what counts.
  const one = await seller.post("/offers", offerOf(flat({ tower: "B" }, await make.spot())));
  const other = await t.signIn("Tower left out");
  const spot = await make.spot();
  expect((await other.post("/properties/match", flat({}, spot))).body).toEqual({ result: "new" });
  const sent = await other.post("/offers", offerOf(flat({}, spot)));
  expect(sent.status).toBe(201);
  expect(sent.body.propertyId).not.toBe(one.body.propertyId);
  const { rows } = await t.owner.query("select outcome from match_decision where property_id = $1", [
    sent.body.propertyId,
  ]);
  expect(rows).toEqual([{ outcome: "waiting" }]);
});

test("twenty people with one khasra, with and without a plot number, make no second property unseen", async () => {
  const people = await Promise.all(Array.from({ length: 20 }, (_, i) => t.signIn(`Khasra ${i}`)));
  const at = await make.spot();
  const [plain, numbered] = [
    await make.plot("881/4", at),
    await make.plot("881/4", { ...at, identity: { khasra: "881/4", plot: "2" } }),
  ];
  const replies = await Promise.all(
    people.map((person, i) => person.post("/offers", offerOf(i % 2 ? plain : numbered))),
  );
  const made = new Set(replies.filter((reply) => reply.status === 201).map((reply) => reply.body.propertyId));
  expect(made.size).toBe(1);
  for (const reply of replies.filter((row) => row.status !== 201)) expect(reply.body.code).toBe("POSSIBLE_MATCH");
});

test("fifty listings at once in one locality all arrive", async () => {
  const people = await Promise.all(Array.from({ length: 50 }, (_, i) => t.signIn(`Busy ${i}`)));
  const homes = await Promise.all(people.map(() => make.home()));
  const replies = await Promise.all(people.map((person, i) => person.post("/offers", offerOf(homes[i]!))));
  expect(replies.map((reply) => reply.status)).toEqual(people.map(() => 201));
  expect(new Set(replies.map((reply) => reply.body.propertyId)).size).toBe(50);
});

test("an offer needs the seller's yes to a public place, and the yes is kept with its text", async () => {
  const seller = await t.signIn("Yes");
  const property = await make.home();
  const refused = await seller.post("/offers", offerOf(property, { publicPlace: undefined }));
  expect(refused.body.problems.publicPlace.code).toBe("public_place");
  const made = await seller.post("/offers", offerOf(property));
  const { rows } = await t.owner.query(
    "select public_place_text as text, public_place_agreed_at is not null as dated from offer where id = $1",
    [made.body.id],
  );
  expect(rows).toEqual([{ text: "1", dated: true }]);
});

test("a home without its bedrooms is a draft that cannot be sent, and a studio has none", async () => {
  const seller = await t.signIn("Bedrooms");
  const left = async (bedrooms: number | undefined) => {
    const made = await seller.post("/offers", offerOf(await make.home({ bedrooms })));
    return (await seller.get(`/offers/${made.body.id}`)).body.missing;
  };
  expect(await left(undefined)).toContain("bedrooms");
  expect(await left(0)).not.toContain("bedrooms");

  // Somebody who joins that draft cannot change it. What they said themselves counts.
  const home = await make.home({ bedrooms: undefined });
  await seller.post("/offers", offerOf(home));
  const second = await t.signIn("Said it");
  const joined = await second.post("/offers", offerOf({ ...home, bedrooms: 3 }));
  expect((await second.get(`/offers/${joined.body.id}`)).body.missing).not.toContain("bedrooms");
});

test("a hidden property cannot be joined by its id", async () => {
  const [first, second] = [await t.signIn("Hidden"), await t.signIn("Guesser")];
  const made = await first.post("/offers", offerOf(await make.home()));
  const joined = await second.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    propertyId: made.body.propertyId,
  });
  expect(joined.body.code).toBe("NOT_FOUND");
});

test("the place decides about its PIN codes and district, and the state about the boundary", async () => {
  const seller = await t.signIn("Checked place");
  const at = await make.place("Tatibandh");
  await t.owner.query("update locality set pin_codes = '{492099}' where id = $1", [at.id]);
  const here = { localityId: at.id, latitude: at.latitude, longitude: at.longitude };
  const pin = await seller.post("/properties/match", await make.home(here));
  expect(pin.body.problems.pinCode.code).toBe("pin_code_place");
  const right = { ...here, pinCode: "492099" };
  const district = await seller.post("/properties/match", await make.home({ ...right, district: "Durg" }));
  expect(district.body.problems.district.code).toBe("district_place");
  expect((await seller.post("/properties/match", await make.home({ ...right, district: "रायपुर" }))).status).toBe(200);
});

test("the facts of the first proven seller win, and what a second one says goes to a reviewer", async () => {
  const [stranger, owner, second] = [
    await t.signIn("First entry"),
    await t.signIn("Real owner"),
    await t.signIn("Second owner"),
  ];
  const at = await make.spot();
  const facts = (more: object) => make.plot("905/1", { ...at, ...more });
  const first = await stranger.post("/offers", offerOf(await facts({ typedAddress: "Wrong corner, Raipur" })));
  const proven = await make.live(owner, { property: await facts({ typedAddress: "Behind the school, Raipur" }) });
  expect(proven.propertyId).toBe(first.body.propertyId);
  expect(proven.status).toBe("live");
  const page = (await t.client().get(`/properties/${proven.propertyId}`)).body;
  expect(page.typedAddress).toBe("Behind the school, Raipur");
  // The stranger still sees their own words in a draft of theirs only while the page is not public.
  expect((await stranger.get(`/offers/${first.body.id}`)).body.typedAddress).toBe("Behind the school, Raipur");

  await make.live(second, {
    role: "representative",
    property: await facts({ area: { value: 4000, unit: "sqft" } }),
  });
  const { rows } = await t.owner.query(
    "select proposed, requested_by::text as by from property_correction where property_id = $1",
    [proven.propertyId],
  );
  expect(rows).toEqual([{ proposed: { areaSqft: 4000 }, by: second.id }]);
});

/** Letters only. Digits by chance can look like a phone number, which keeps a listing from the public. */
const ownName = () => crypto.randomUUID().replace(/\d/g, (digit) => "ghjkmnpqrs"[Number(digit)]!);
/** A flat with a building of its own, so that it matches no other. */
const flatOf = async (more: object = {}) => ({
  type: "flat",
  ...(await make.spot()),
  typedAddress: "Behind the market, Shankar Nagar, Raipur",
  pinCode: "492007",
  locationFrom: "map",
  area: { value: 1100, unit: "sqft" },
  bedrooms: 2,
  // No random id can hold this number, because of its letter.
  identity: { building: `Private ${ownName()}`, tower: "C", floor: "7", unit: "N7031" },
  ...more,
});
const centreOf = async () => {
  const { latitude, longitude } = await make.place();
  return { latitude, longitude };
};

test("who joins a public page by its id sees what the page shows, and no door number", async () => {
  const [owner, stranger] = [await t.signIn("Private owner"), await t.signIn("Joins to look")];
  const property = await flatOf();
  const live = await make.live(owner, { property });
  const joined = await stranger.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "representative",
    propertyId: live.propertyId,
  });
  const see = async (who: typeof stranger, id: string) => (await who.get(`/offers/${id}`)).body;
  const seen = await see(stranger, joined.body.id);
  expect(seen).toMatchObject({ privateUnit: null, latitude: property.latitude, typedAddress: property.typedAddress });
  expect(seen.details.identity).toEqual({ building: property.identity.building, tower: "C" });
  expect(seen.details).toHaveProperty("area");
  expect(JSON.stringify(seen)).not.toMatch(new RegExp(`N7031|${owner.id}|centreL`));
  expect((await see(owner, live.offerId)).details.identity.unit).toBe("N7031");
  expect((await see(owner, live.offerId)).privateUnit).toBe("N7031");

  // The yes to the exact place was never given, so the pin is that of the locality.
  await t.owner.query("update offer set public_place_agreed_at = null, public_place_text = null where id = $1", [
    live.offerId,
  ]);
  expect(await see(stranger, joined.body.id)).toMatchObject({ ...(await centreOf()), boundaryGeojson: null });

  await owner.post(`/offers/${live.offerId}/close`, { reason: "withdrawn" });
  const closed = await see(stranger, joined.body.id);
  expect(closed).toMatchObject({ typedAddress: "", pinCode: "", details: { identity: {} }, ...(await centreOf()) });
});

test("who said the facts themselves sees their own number beside those of the page", async () => {
  const [owner, second] = [await t.signIn("Said first"), await t.signIn("Said the same")];
  const property = await flatOf();
  await make.live(owner, { property });
  const joined = await second.post("/offers", offerOf(property, { sellerRole: "representative" }));
  expect(joined.body.joined).toBe(true);
  const seen = (await second.get(`/offers/${joined.body.id}`)).body;
  expect(seen).toMatchObject({ privateUnit: "N7031", details: { identity: { unit: "N7031", floor: "7" } } });
  expect(JSON.stringify(seen)).not.toContain(owner.id);
});

test("a match with a page that hides its pin tells neither the pin nor the distance", async () => {
  const [owner, asking] = [await t.signIn("Hides the pin"), await t.signIn("Asks for the pin")];
  const plot = await make.plot("9071/3");
  await make.live(owner, { property: plot, publicPlace: false });
  const same = (await asking.post("/properties/match", { ...plot, latitude: plot.latitude + 0.0003 })).body;
  expect(same).toMatchObject({ result: "same", property: await centreOf() });

  const at = await make.spot();
  const home = await make.live(owner, { property: await make.home(at), publicPlace: false });
  const near = await make.home({ ...at, identity: { municipalNumber: `H-${home.offerId.slice(-6)}` } });
  const { candidates } = (await asking.post("/properties/match", near)).body;
  expect(candidates).toHaveLength(1);
  expect(candidates[0].id).toBe(home.propertyId);
  for (const field of ["latitude", "longitude", "metres", "score"]) expect(candidates[0]).not.toHaveProperty(field);

  await t.owner.query("update offer set public_place_agreed_at = now(), public_place_text = 'I agree' where id = $1", [
    home.offerId,
  ]);
  expect((await asking.post("/properties/match", near)).body.candidates[0]).toMatchObject({
    metres: 0,
    latitude: at.latitude,
  });
});
