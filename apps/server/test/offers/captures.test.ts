import { afterAll, beforeAll, expect, test } from "vitest";
import { deleteOldData } from "../../src/clock.ts";
import { stores } from "../../src/files.ts";
import { evaluateOffer } from "../../src/publishing.ts";
import { switches } from "../../src/settings.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker, picture } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let reviewer: Client;

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  reviewer = await make.staffMember("reviewer");
});
afterAll(async () => {
  switches.capture = false;
  await make.stop();
  await t.stop();
});

const rows = async (text: string, values: unknown[] = []) => (await t.owner.query(text, values)).rows;
const checkOf = async (offerId: string) =>
  (await rows("select result::text, reason from offer_check where offer_id = $1 and kind = 'capture'", [offerId]))[0];
const statusOf = async (offerId: string) =>
  (await rows("select status::text from offer where id = $1", [offerId]))[0].status;
const VIDEO = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2000, 7)]);

/** Somebody at the property, who has no account. */
const visitor = () => t.client();
async function pinOf(offerId: string) {
  const [pin] = await rows(
    "select p.latitude, p.longitude from property p join offer o on o.property_id = p.id where o.id = $1",
    [offerId],
  );
  return pin as { latitude: number; longitude: number };
}
async function shoot(
  token: string,
  kind: "photo" | "video",
  at: { latitude: number; longitude: number },
  data?: Buffer,
) {
  return t.app.inject({
    method: "POST",
    url: "/v1/capture/files",
    headers: {
      "content-type": "application/octet-stream",
      "x-capture": JSON.stringify({ token, kind, latitude: at.latitude, longitude: at.longitude, accuracyM: 8 }),
    },
    payload: data ?? (kind === "photo" ? await picture() : VIDEO),
  });
}
async function captureAt(seller: Client, offerId: string, at: { latitude: number; longitude: number }) {
  const { token } = (await seller.post(`/offers/${offerId}/capture`, {})).body;
  for (const kind of ["photo", "photo", "photo", "video"] as const) {
    const made = await shoot(token, kind, at);
    expect([made.statusCode, made.body]).toEqual([201, expect.anything()]);
  }
  expect((await visitor().post("/capture/send", { token })).body).toEqual({ sent: true });
  return token as string;
}

test("staff ask for new photos, and the listing waits until they were made at the pin and the owner answers", async () => {
  const seller = await t.signIn("Asked Owner");
  const { offerId } = await make.live(seller);
  expect((await seller.get(`/offers/${offerId}/capture`)).body.needed).toBe(false);
  const asked = await reviewer.post(`/staff/offers/${offerId}/capture`, { reason: "The photos show another house" });
  expect(asked.body.status).toBe("checking");
  expect(await checkOf(offerId)).toEqual({ result: "pending", reason: "capture_needed" });
  expect((await seller.get(`/offers/${offerId}/capture`)).body).toMatchObject({
    needed: true,
    asked: "The photos show another house",
    answer: true,
  });
  const pin = await pinOf(offerId);
  const token = await captureAt(seller, offerId, pin);
  // The link worked once.
  expect((await visitor().post("/capture/open", { token })).body.code).toBe("LINK_ENDED");
  expect((await shoot(token, "photo", pin)).statusCode).toBe(410);
  expect(await checkOf(offerId)).toEqual({ result: "pending", reason: "capture_answer" });
  expect((await seller.post(`/offers/${offerId}/capture/answer`, { mine: true })).body.status).toBe("live");

  const { capture } = (await reviewer.get(`/staff/offers/${offerId}/summary`)).body;
  expect(capture.code).toMatch(/^\d{4}$/);
  expect(capture.files.map((file: { kind: string; metres: number }) => [file.kind, file.metres])).toEqual([
    ["photo", 0],
    ["photo", 0],
    ["photo", 0],
    ["video", 0],
  ]);
  const path = `/staff/capture-files/${capture.files[0].id}`;
  expect((await reviewer.get(path)).status).toBe(200);
  // Not even the seller can open one, and nothing of it is in what everybody sees.
  expect((await seller.get(path)).status).toBe(403);
  expect(JSON.stringify((await seller.get(`/offers/${offerId}`)).body)).not.toContain(capture.files[0].id);
  // A second question needs new photos.
  await reviewer.post(`/staff/offers/${offerId}/capture`, { reason: "Still not clear" });
  expect(await checkOf(offerId)).toEqual({ result: "pending", reason: "capture_needed" });
});

test("photos made elsewhere go to a reviewer, who may pass them", async () => {
  const seller = await t.signIn("Far Owner");
  const { offerId } = await make.live(seller);
  await reviewer.post(`/staff/offers/${offerId}/capture`, { reason: "Please show the house" });
  const pin = await pinOf(offerId);
  await captureAt(seller, offerId, { ...pin, latitude: pin.latitude + 0.02 });
  await seller.post(`/offers/${offerId}/capture/answer`, { mine: true });
  expect(await checkOf(offerId)).toEqual({ result: "pending", reason: "capture_far" });
  const { checks } = (await reviewer.get(`/staff/offers/${offerId}/summary`)).body;
  const { mark } = checks.find((check: { kind: string }) => check.kind === "capture");
  const passed = await reviewer.post(`/staff/offers/${offerId}/decision`, {
    result: "passed",
    reason: "The phone was wrong, the house is the same",
    check: "capture",
    mark,
  });
  expect(passed.status).toBe(200);
  expect(await statusOf(offerId)).toBe("live");
});

test("an unfinished, wrong or old link gives nothing", async () => {
  const seller = await t.signIn("Link Owner");
  const { offerId } = await make.live(seller);
  const pin = await pinOf(offerId);
  const first = (await seller.post(`/offers/${offerId}/capture`, {})).body.token;
  const { token } = (await seller.post(`/offers/${offerId}/capture`, {})).body;
  expect((await visitor().post("/capture/open", { token: first })).body.code).toBe("LINK_ENDED");
  const opened = await visitor().post("/capture/open", { token });
  expect(opened.body).toMatchObject({ type: "home", photos: 3, files: [] });
  // The address belongs to nobody who only has the link.
  expect(JSON.stringify(opened.body)).not.toContain("Address");
  expect((await visitor().post("/capture/send", { token })).body.code).toBe("WRONG_STEP");
  expect((await shoot(token, "photo", pin, Buffer.from("not a picture"))).statusCode).toBe(422);
  expect((await shoot(token, "video", pin, Buffer.from("not a video at all"))).statusCode).toBe(422);
  await rows("update capture set expires_at = now() - interval '1 minute' where offer_id = $1", [offerId]);
  expect((await visitor().post("/capture/open", { token })).body.code).toBe("LINK_ENDED");
  const other = await t.signIn("Somebody Else");
  expect((await other.post(`/offers/${offerId}/capture`, {})).status).toBe(404);
});

test("a new seller is asked, one with three approved listings mostly not, and an upheld report asks again", async () => {
  const seller = await t.signIn("Growing Seller");
  const made = [];
  for (let at = 0; at < 4; at++) made.push((await make.live(seller)).offerId);
  const needed = async (offerId: string) => (await seller.get(`/offers/${offerId}/capture`)).body.needed;
  const { offerId: early } = await make.live(await t.signIn("First Listing"));
  switches.capture = true;
  try {
    // What was public before captures were asked for stays.
    expect(await needed(made[0]!)).toBe(false);
    for (let look = 0; look < 3; look++) {
      await t.db.transaction().execute((trx) => evaluateOffer(trx, early));
      expect(
        await rows("select kind, reason from offer_check where offer_id = $1 and result <> 'passed'", [early]),
      ).toEqual([]);
      expect(await statusOf(early)).toBe("live");
    }
    const last = made[3]!;
    await rows("update offer set published_at = null, status = 'checking' where id = $1", [last]);
    const sampled = Number.parseInt(last.slice(-6), 16) % 20 === 0;
    expect(await needed(last)).toBe(sampled);
    await rows("update offer set published_at = null, status = 'checking' where id = $1", [made[2]]);
    expect(await needed(last)).toBe(true);
    await rows("update offer set published_at = now(), status = 'live' where id = $1", [made[2]]);
    await rows(
      "insert into complaint (subject_type, subject_id, category, description, acknowledge_by, resolve_by, outcome, resolved_at) values ('offer', $1, 'fake_listing', 'It is false', now(), now(), 'upheld', now())",
      [made[0]],
    );
    expect(await needed(last)).toBe(true);
  } finally {
    switches.capture = false;
  }
});

test("a listing that went public without photos of the spot stays public, unless staff ask", async () => {
  const seller = await t.signIn("Needed None");
  const { offerId } = await make.live(seller);
  await rows("update offer_check set reason = 'not_needed' where offer_id = $1 and kind = 'capture'", [offerId]);
  await rows(
    "insert into fraud_signal (kind, account_id, offer_id, details, fingerprint) values ('odd_price', $1, $2, '{}', $3)",
    [seller.id, offerId, `odd|${offerId}`],
  );
  switches.capture = true;
  try {
    // It is the first listing of this seller and has an open signal: a new one would be asked.
    expect((await seller.get(`/offers/${offerId}/capture`)).body.needed).toBe(false);
    await t.db.transaction().execute((trx) => evaluateOffer(trx, offerId));
    expect(await statusOf(offerId)).toBe("live");
    await rows("update offer set capture_asked = 'Show the door', capture_asked_at = now() where id = $1", [offerId]);
    await t.db.transaction().execute((trx) => evaluateOffer(trx, offerId));
    expect(await statusOf(offerId)).toBe("checking");
  } finally {
    switches.capture = false;
  }
});

test("the files are deleted from the store with their rows", async () => {
  const seller = await t.signIn("Old Owner");
  const { offerId } = await make.live(seller);
  await captureAt(seller, offerId, await pinOf(offerId));
  const files = await rows(
    "select f.storage_key from capture_file f join capture c on c.id = f.capture_id where c.offer_id = $1",
    [offerId],
  );
  expect(files).toHaveLength(4);
  expect(await stores.local.size(files[0].storage_key)).toBeGreaterThan(0);
  await rows("update capture set expires_at = now() - interval '91 days' where offer_id = $1", [offerId]);
  await deleteOldData(make.worker);
  await expect(stores.local.size(files[0].storage_key)).rejects.toThrow();
  expect(await rows("select sent_at from capture where offer_id = $1", [offerId])).toHaveLength(1);
});

test("a photo reported as false says so, until a reviewer has decided", async () => {
  const seller = await t.signIn("Photo Owner");
  const { offerId, propertyId } = await make.live(seller);
  const [photo] = await rows("select id from media where offer_id = $1 and kind = 'photo' order by position", [
    offerId,
  ]);
  const doubt = async () => {
    const { media } = (await t.client().get(`/properties/${propertyId}`)).body;
    return media.find((item: { id: string }) => item.id === photo.id)?.inDoubt;
  };
  const report = (who: { post: Client["post"] }) =>
    who.post("/complaints", {
      category: "false_photo",
      subjectType: "media",
      subjectId: photo.id,
      description: "This is a photo of my own house",
    });
  expect(await doubt()).toBe(false);
  // Neither a stranger without an account nor one new account is enough.
  await report(t.client());
  expect(await doubt()).toBe(false);
  const first = await report(await t.signIn("Reporter One"));
  expect(await doubt()).toBe(false);
  await report(await t.signIn("Reporter Two"));
  expect(await doubt()).toBe(true);
  const decided = await reviewer.post(`/staff/complaints/${first.body.number}/decision`, {
    outcome: "upheld",
    reason: "The photo is of another house",
    withGroup: true,
  });
  expect(decided.status).toBe(200);
  expect(await doubt()).not.toBe(true);
  switches.capture = true;
  try {
    // The next listing of this seller needs photos made on the spot, however many came before.
    for (let at = 0; at < 3; at++) await make.live(seller);
    const { offerId: next } = await make.live(seller);
    await rows("update offer set published_at = null, status = 'checking' where id = $1", [next]);
    expect((await seller.get(`/offers/${next}/capture`)).body.needed).toBe(true);
  } finally {
    switches.capture = false;
  }
});
