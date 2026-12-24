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

const checkOf = (body: { checks: { kind: string; result: string; reason: string }[] }, kind: string) =>
  body.checks.find((check) => check.kind === kind)!;

test("the same place is found in Hindi, English and with spelling mistakes", async () => {
  const { id } = await make.place("Shankar Nagar");
  for (const q of ["Shankar Nagar", "shankarnagar", "Sankar Nagr", "शंकर नगर", "शंकरनगर"]) {
    const { items } = (await t.client().get(`/localities?q=${encodeURIComponent(q)}`)).body;
    expect(items[0]?.id, q).toBe(id);
  }
});

test("a home goes from draft to public only after every check", async () => {
  const seller = await t.signIn("Owner Asha");
  const made = await seller.post("/offers", { intent: "sale", sellerRole: "owner", property: await make.home() });
  const early = await seller.post(`/offers/${made.body.id}/submit`);
  expect(early).toMatchObject({ status: 422, body: { code: "INCOMPLETE" } });
  expect(early.body.missing).toEqual(["price", "tribal_land", "photos", "authority", "identity"]);
  expect((await t.client().get(`/properties/${made.body.propertyId}`)).status).toBe(404);

  const other = await t.signIn("Owner Bela");
  const { offerId, propertyId, status } = await make.live(other);
  expect(status).toBe("live");
  const page = (await t.client().get(`/properties/${propertyId}`)).body;
  expect(page.available).toBe(true);
  expect(page.sellers).toHaveLength(1);
  expect(page.sellers[0].checks.map((check: { kind: string }) => check.kind)).toEqual(["identity"]);
  expect(page.media).toHaveLength(3);
  expect(page.media[0].variants[0].url).toContain("/v1/files/");
  expect(JSON.stringify(page)).not.toContain(other.phone);
  const picture = await t.client().get(page.media[0].variants[0].url.replace("/v1", ""));
  expect(picture.headers["content-type"]).toBe("image/webp");
  expect((await other.get(`/offers/${offerId}`)).body.last30Days.views).toBe(1);
});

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

test("a likely match asks first, then waits for a reviewer and can be merged and separated", async () => {
  const [one, two] = await make.reviewers();
  const at = await make.spot();
  const first = await t.signIn("Near A");
  const second = await t.signIn("Near B");
  const live = await make.live(first, { property: await make.home(at) });

  const property = await make.home({
    ...at,
    latitude: at.latitude + 0.0001,
    identity: { municipalNumber: "RMC-44120" },
  });
  const asked = await second.post("/offers", { intent: "sale", sellerRole: "owner", property });
  expect(asked).toMatchObject({ status: 409, body: { code: "POSSIBLE_MATCH" } });
  expect(asked.body.candidates[0].id).toBe(live.propertyId);

  const made = await second.post("/offers", {
    intent: "sale",
    sellerRole: "owner",
    property,
    different: true,
    terms: make.SALE,
  });
  await make.verify(second);
  for (let i = 0; i < 3; i++) await make.photo(second, made.body.id);
  const paper = await second.post(`/offers/${made.body.id}/authority`, {
    kind: "power_of_attorney",
    documentId: await make.document(second),
  });
  await second.post(`/offers/${made.body.id}/submit`);
  await one.post(`/staff/authority/${paper.body.id}/decision`, { result: "passed", reason: "Papers fine" });
  const waiting = (await second.get(`/offers/${made.body.id}`)).body;
  expect(waiting.status).toBe("checking");
  expect(checkOf(waiting, "duplicate").result).toBe("pending");

  const buyer = await t.signIn("Saver");
  await t.owner.query("insert into saved_property values ($1, $2)", [buyer.id, made.body.propertyId]);

  const queue = (await one.get("/staff/queues/matches")).body.items;
  const match = queue.find((item: { propertyId: string }) => item.propertyId === made.body.propertyId);
  expect(match.candidate.id).toBe(live.propertyId);
  const asks = await one.post(`/staff/matches/${match.id}/decision`, { same: true, reason: "Same gate and well" });
  expect((await one.post(`/staff/approvals/${asks.body.id}`, { decision: "approved" })).body.code).toBe(
    "SECOND_PERSON",
  );
  const merged = await two.post(`/staff/approvals/${asks.body.id}`, { decision: "approved" });
  expect(merged.status).toBe(200);

  const moved = await t.client().get(`/properties/${made.body.propertyId}`);
  expect(moved.body).toEqual({ movedTo: live.propertyId });
  expect((await t.client().get(`/properties/${live.propertyId}`)).body.sellers).toHaveLength(2);
  const saves = await t.owner.query("select property_id from saved_property where account_id = $1", [buyer.id]);
  expect(saves.rows[0].property_id).toBe(live.propertyId);

  const undo = await one.post(`/staff/merges/${merged.body.mergeId}/undo`, { reason: "They are two houses" });
  await two.post(`/staff/approvals/${undo.body.id}`, { decision: "approved" });
  expect((await t.client().get(`/properties/${live.propertyId}`)).body.sellers).toHaveLength(1);
  const back = await t.owner.query("select property_id from saved_property where account_id = $1", [buyer.id]);
  expect(back.rows[0].property_id).toBe(made.body.propertyId);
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

test("the deposit limit and the smallest farm plot are enforced", async () => {
  const landlord = await t.signIn("Landlord");
  await expect(make.live(landlord, { intent: "rent", terms: { depositPaise: 60_001_00 } })).rejects.toThrow(
    "DEPOSIT_TOO_HIGH",
  );
  const fine = await t.signIn("Fair landlord");
  const { offerId, status } = await make.live(fine, { intent: "rent", terms: { depositPaise: 60_000_00 } });
  expect(status).toBe("live");
  const raised = await fine.patch(`/offers/${offerId}`, { depositPaise: 80_000_00 });
  expect(raised.body).toMatchObject({ code: "DEPOSIT_TOO_HIGH", mostPaise: 60_000_00 });

  const farmer = await t.signIn("Farmer");
  const small = await make.plot("901/7", { type: "farmland", details: { landUse: "agricultural" } });
  await expect(make.live(farmer, { property: small })).rejects.toThrow("PLOT_TOO_SMALL");
});

test("land needs a live video check, and tribal land always needs a reviewer", async () => {
  const seller = await t.signIn("Land");
  const [reviewer] = await make.reviewers();
  const property = await make.plot("333/9", { area: { value: 0.1, unit: "acre" } });
  const { offerId } = await make.live(seller, { property, terms: { tribalLand: "unknown" } });
  const waiting = (await seller.get(`/offers/${offerId}`)).body;
  expect(checkOf(waiting, "live_video").result).toBe("passed");
  expect(checkOf(waiting, "tribal_land").result).toBe("pending");
  expect(waiting.status).toBe("checking");
  const done = await reviewer.post(`/staff/offers/${offerId}/decision`, {
    check: "tribal_land",
    result: "passed",
    reason: "Record shows general category since 1954",
  });
  expect(done.body.status).toBe("live");
});

test("a broker needs a registration and an owner's consent, and the owner can withdraw it", async () => {
  const owner = await t.signIn("Real Owner");
  const { propertyId } = await make.live(owner);
  const broker = await t.signIn("Broker");
  const made = await broker.post("/offers", { intent: "sale", sellerRole: "broker", propertyId, terms: make.SALE });
  await make.verify(broker);
  for (let i = 0; i < 3; i++) await make.photo(broker, made.body.id);
  const own = await broker.post(`/offers/${made.body.id}/authority`, {
    kind: "owner_consent",
    ownerContact: broker.phone,
  });
  expect(own.status).toBe(400);
  await broker.post(`/offers/${made.body.id}/authority`, { kind: "owner_consent", ownerContact: owner.phone });
  await broker.post(`/offers/${made.body.id}/submit`);

  const asked = (await owner.get("/me/consent-requests")).body.items;
  expect(asked).toHaveLength(1);
  expect((await broker.get("/me/consent-requests")).body.items).toHaveLength(0);
  expect((await owner.post(`/me/consent-requests/${asked[0].id}`, { allow: true })).body.ownershipChecked).toBe(true);
  expect((await broker.get(`/offers/${made.body.id}`)).body.status).toBe("checking");
  await make.verify(broker, "rera_agent");
  expect((await broker.get(`/offers/${made.body.id}`)).body.status).toBe("live");
  const page = (await t.client().get(`/properties/${propertyId}`)).body;
  expect(page.sellers.map((seller: { role: string }) => seller.role).sort()).toEqual(["broker", "owner"]);

  expect(
    (await t.signIn("Stranger").then((x) => x.delete(`/properties/${propertyId}/broker-consents/${made.body.id}`)))
      .status,
  ).toBe(404);
  expect((await owner.delete(`/properties/${propertyId}/broker-consents/${made.body.id}`)).status).toBe(204);
  expect((await t.client().get(`/properties/${propertyId}`)).body.sellers).toHaveLength(1);
});

test("a broker's friend cannot stand in for the owner", async () => {
  const broker = await t.signIn("Sly broker");
  const friend = await t.signIn("Friend");
  const made = await broker.post("/offers", {
    intent: "sale",
    sellerRole: "broker",
    property: await make.home(),
    terms: make.SALE,
  });
  await broker.post(`/offers/${made.body.id}/authority`, { kind: "owner_consent", ownerContact: friend.phone });
  const [asked] = (await friend.get("/me/consent-requests")).body.items;
  const reply = await friend.post(`/me/consent-requests/${asked.id}`, { allow: true });
  expect(reply.body).toEqual({ allowed: true, ownershipChecked: false });
  expect((await broker.get(`/offers/${made.body.id}`)).body.authority[0]).toMatchObject({
    result: "pending",
    note: "owner_agreed",
  });
});

test("two people who both prove identity and claim ownership freeze the property", async () => {
  const first = await t.signIn("Claim A");
  const second = await t.signIn("Claim B");
  const [reviewer] = await make.reviewers();
  const { propertyId, offerId } = await make.live(first);
  const rival = await make.live(second, { propertyId });
  expect(rival.status).toBe("checking");
  expect((await t.client().get(`/properties/${propertyId}`)).body).toMatchObject({ frozen: true, available: true });
  const notices = (await first.get("/me/notifications")).body.items.map((item: { template: string }) => item.template);
  expect(notices).toContain("ownership_question");
  await reviewer.post(`/staff/offers/${rival.offerId}/decision`, { action: "remove", reason: "Forged deed" });
  await reviewer.post(`/staff/offers/${offerId}/decision`, {
    check: "dispute",
    result: "passed",
    reason: "Original deed seen",
  });
  expect((await t.client().get(`/properties/${propertyId}`)).body.frozen).toBe(false);
  expect((await second.get(`/offers/${rival.offerId}`)).body).toMatchObject({
    status: "removed",
    closedReason: "Forged deed",
  });
});

test("phone numbers and unfair preferences send a live offer back to review", async () => {
  const seller = await t.signIn("Words");
  const { offerId } = await make.live(seller);
  const edited = await seller.patch(`/offers/${offerId}`, { description: "Only for Hindu family. Call 98765 43210" });
  expect(edited.body.status).toBe("checking");
  const fixed = await seller.patch(`/offers/${offerId}`, { description: "Any family is welcome." });
  expect(fixed.body.status).toBe("live");
});

test("an edit made on an old copy is refused", async () => {
  const seller = await t.signIn("Two tabs");
  const { offerId } = await make.live(seller);
  const { version } = (await seller.get(`/offers/${offerId}`)).body;
  const match = { "if-match": `"${version}"` };
  expect((await seller.patch(`/offers/${offerId}`, { pricePaise: 44_00_000_00 }, match)).status).toBe(200);
  const old = await seller.patch(`/offers/${offerId}`, { pricePaise: 43_00_000_00 }, match);
  expect(old).toMatchObject({ status: 409, body: { code: "CHANGED" } });
  const { prices } = (
    await t.client().get(`/properties/${(await seller.get(`/offers/${offerId}`)).body.propertyId}/history`)
  ).body;
  expect(prices.at(-1).pricePaise).toBe(44_00_000_00);
});

test("nobody can see or change another person's offer", async () => {
  const [a, b] = await Promise.all([t.signIn("Mine"), t.signIn("Not mine")]);
  const made = await a.post("/offers", { intent: "sale", sellerRole: "owner", property: await make.home() });
  const path = `/offers/${made.body.id}`;
  const tries = await Promise.all([
    b.get(path),
    b.patch(path, { pricePaise: 100_00 }),
    b.post(`${path}/submit`),
    b.post(`${path}/close`, { reason: "sold" }),
    b.post(`${path}/media`, { kind: "photo", bytes: 10 }),
    b.post(`${path}/authority`, { kind: "owner_consent", ownerContact: a.phone }),
  ]);
  expect(tries.map((reply) => reply.status)).toEqual([404, 404, 404, 404, 404, 404]);
});

test("an owner's sale closes every sale offer, and a broker's word does not", async () => {
  const owner = await t.signIn("Selling");
  const { propertyId, offerId } = await make.live(owner);
  const other = await t.signIn("Holds power");
  const helper = await make.live(other, { propertyId, role: "representative" });
  expect(helper.status).toBe("live");
  const saver = await t.signIn("Watcher");
  await t.owner.query("insert into saved_property values ($1, $2)", [saver.id, propertyId]);
  const second = await other.post(`/offers/${helper.offerId}/close`, { reason: "sold" });
  expect(second.body).toEqual({ closed: [helper.offerId], ownerMustConfirm: true });
  expect((await t.client().get(`/properties/${propertyId}`)).body.sellers).toHaveLength(1);
  await owner.post(`/offers/${offerId}/close`, { reason: "sold" });
  expect((await t.client().get(`/properties/${propertyId}`)).body).toMatchObject({ available: false });
  expect((await saver.get("/me/notifications")).body.items[0].template).toBe("saved_closed");
});

test("a state without reviewed rules cannot publish", async () => {
  const { rows } = await t.owner.query(
    `insert into locality (official_code, state_code, district, name_en, latitude, longitude, search_keys)
     values ('KL-T', 'KL', 'Kochi', 'Kochi', 9.93, 76.26, 'kc') returning id`,
  );
  const seller = await t.signIn("Kerala");
  const property = await make.home({
    localityId: rows[0].id,
    latitude: 9.93,
    longitude: 76.26,
    typedAddress: "MG Road, Kochi, Kerala",
  });
  await expect(make.live(seller, { property })).rejects.toThrow("STATE_CLOSED");
  expect((await seller.post("/states/KL/interest")).status).toBe(204);
});
