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
