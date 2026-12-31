import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, test } from "vitest";
import { cellOf, cellsOf, inside } from "../src/advert-area.ts";
import { endAdvertVideos, processAdvertVideo } from "../src/advert-video.ts";
import { buildSearch } from "../src/clock/search-row.ts";
import { converter } from "../src/convert.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker, picture } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let admin: Client;
let reviewer: Client;
let place: { id: string; latitude: number; longitude: number };

const BROWSER = { "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile" };
const PAINTER = {
  name: "Rang Painters",
  category: "painter",
  about: "We paint houses inside and outside in Raipur.",
  website: "https://rang.example",
  phone: "+919826012345",
  place: null,
};

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  admin = await make.staffMember("admin");
  reviewer = await make.staffMember("reviewer");
  await rows("update product_setting set enabled = true where name = 'advertising'");
  [place] = (await rows(
    "select id, latitude, longitude from locality where latitude is not null and longitude is not null order by name_en limit 1",
  )) as [typeof place];
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const rows = async (text: string, values: unknown[] = []) => (await t.owner.query(text, values)).rows;
const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const advert = (more: object = {}) => ({
  headline: "Your walls like new",
  body: "Two rooms in one day, with the paint.",
  opens: "website",
  areas: [{ name: "Here", latitude: place.latitude, longitude: place.longitude, km: 5 }],
  pays: "both",
  budgetPaise: 100_00,
  startsAt: day(-1),
  endsAt: day(30),
  ...more,
});
const shown = async (path = `/local-adverts?locality=${place.id}`) => (await t.client().get(path)).body.items;

const decideBusiness = async (id: string, reason = "A real business") => {
  const [{ seen }] = await rows("select updated_at as seen from business where id = $1", [id]);
  return admin.post(`/staff/businesses/${id}/decision`, { approve: true, reason, seen });
};

/** A business whose advert is paid, approved and running. */
async function running(name: string, more: object = {}) {
  const owner = await t.signIn(name);
  const { id: business } = (await owner.put("/me/business", { ...PAINTER, name })).body;
  await decideBusiness(business);
  const made = await owner.post("/me/business/adverts", advert(more));
  expect(made.status).toBe(201);
  const { id } = made.body;
  // The payment company is not part of this test.
  await rows("update campaign set status = 'checking' where id = $1", [id]);
  const approved = await reviewer.post(`/staff/campaigns/${id}/decision`, { approve: true, reason: "Fits the rules" });
  expect(approved.status).toBe(200);
  return { owner, business, id: id as string };
}
const stop = (id: string) => rows("update campaign set status = 'ended' where id = $1", [id]);
const dayOf = async (id: string) =>
  (await rows("select views, clicks, spent_paise::int as spent from campaign_day where campaign_id = $1", [id]))[0];

test("a reported business goes to an admin until somebody decides", async () => {
  const { owner, business, id } = await running("Reported Painter");
  const inList = async () =>
    (await admin.get("/staff/queues/businesses")).body.items.find((one: { id: string }) => one.id === business);
  expect(await inList()).toBeUndefined();
  const made = await t.client().post("/complaints", {
    category: "other",
    subjectType: "business",
    subjectId: business,
    description: "They took money and never came.",
  });
  expect(made.status).toBe(201);
  expect(await inList()).toMatchObject({ reported: true, state: "approved" });
  expect((await decideBusiness(business, "Looked at it again")).status).toBe(200);
  expect(await inList()).toBeUndefined();
  expect((await owner.get("/me/business")).status).toBe(200);
  await stop(id);
});

test("the adverts of a restricted account rest until the restriction is lifted", async () => {
  const { owner, id } = await running("Restricted Painter");
  const mine = async () => (await shown()).some((one: { id: string }) => one.id === id);
  expect(await mine()).toBe(true);
  for (const status of ["restricted", "suspended"]) {
    await rows("update account set status = $2::account_status where id = $1", [owner.id, status]);
    expect(await mine()).toBe(false);
  }
  await rows("update account set status = 'active' where id = $1", [owner.id]);
  expect(await mine()).toBe(true);
  await stop(id);
});

/** A moving test picture of so many seconds. */
async function clip(seconds: number): Promise<Buffer> {
  const folder = await mkdtemp(join(tmpdir(), "advert-clip-"));
  try {
    const path = join(folder, "clip.mp4");
    const [program, ...first] = converter.program()!;
    const source = ["-f", "lavfi", "-i", `testsrc=size=320x240:rate=5:duration=${seconds}`];
    await promisify(execFile)(program!, [...first, ...source, "-pix_fmt", "yuv420p", path]);
    return await readFile(path);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

test("a video is made smaller, seen by a reviewer first and refused when it is too long", {
  timeout: 120_000,
}, async () => {
  const owner = await t.signIn("Film Painter");
  const { id: business } = (await owner.put("/me/business", { ...PAINTER, name: "Film Painter" })).body;
  await decideBusiness(business);
  const { id } = (await owner.post("/me/business/adverts", advert())).body;
  const send = async (data: Buffer, who = owner) =>
    who.put(`/me/business/adverts/${id}/video`, data, { "content-type": "application/octet-stream" });
  const convert = async () => {
    const [{ video_id: videoId }] = await rows("select video_id from campaign where id = $1", [id]);
    await processAdvertVideo(make.worker, { videoId });
    return videoId as string;
  };
  const mine = async () => (await owner.get("/campaigns")).body.items.find((item: { id: string }) => item.id === id);

  expect((await send(await clip(1), await t.signIn("Other Painter"))).body.code).toBe("WRONG_STEP");
  await send(await clip(40));
  await convert();
  expect(await mine()).toMatchObject({ videoState: "refused", videoReason: "too_long_advert" });
  await send(Buffer.from("no video"));
  await convert();
  expect(await mine()).toMatchObject({ videoState: "refused", videoReason: "not_a_video" });

  expect((await send(await clip(2))).status).toBe(202);
  await rows("update campaign set status = 'checking' where id = $1", [id]);
  const decide = () => reviewer.post(`/staff/campaigns/${id}/decision`, { approve: true, reason: "Fits the rules" });
  expect((await decide()).body.code).toBe("WRONG_STEP");
  const videoId = await convert();
  const [row] = (await reviewer.get("/staff/queues/campaigns")).body.items.filter(
    (one: { id: string }) => one.id === id,
  );
  expect(row.video.url).toContain(videoId);
  expect((await decide()).status).toBe(200);
  const [seen] = await shown();
  expect(seen.video).toEqual({ url: `/v1/files/${videoId}/small.mp4`, poster: `/v1/files/${videoId}/poster.webp` });
  for (const url of Object.values(seen.video as object))
    expect((await t.client().get(url.replace("/v1", ""))).status).toBe(200);
  expect((await send(await clip(1))).body.code).toBe("WRONG_STEP");
  await stop(id);
});

test("a video whose job was lost is given up", async () => {
  const { id } = await running("Lost Painter");
  await rows(
    "update campaign set video_id = gen_random_uuid(), video_state = 'checking', video_at = now() - interval '3 hours' where id = $1",
    [id],
  );
  await endAdvertVideos(make.worker);
  expect((await rows("select video_state, video_reason from campaign where id = $1", [id]))[0]).toEqual({
    video_state: "refused",
    video_reason: "unreadable",
  });
  await stop(id);
});

test("a click can open WhatsApp of the public number", async () => {
  const { id } = await running("Lane Painter", { opens: "whatsapp" });
  const [{ token }] = await shown();
  const click = await t.client().post(`/adverts/${id}/click`, { token }, BROWSER);
  expect(click.body.url).toBe("https://wa.me/919826012345");
  await stop(id);
});

test("the hexagons cover the whole circle, and the exact distance decides", () => {
  const circle = { name: "", latitude: 21.25, longitude: 81.63, km: 3 };
  const cells = new Set(cellsOf([circle]));
  for (let turn = 0; turn < 360; turn += 15) {
    for (const km of [0, 1.5, 2.95]) {
      const at = {
        latitude: circle.latitude + (km / 111.2) * Math.cos((turn * Math.PI) / 180),
        longitude:
          circle.longitude +
          ((km / 111.2) * Math.sin((turn * Math.PI) / 180)) / Math.cos((circle.latitude * Math.PI) / 180),
      };
      expect(cells.has(cellOf(at))).toBe(true);
      expect(inside([circle], at)).toBe(true);
    }
  }
  expect(inside([circle], { latitude: 21.29, longitude: 81.63 })).toBe(false);
  expect(cellsOf([{ ...circle, km: 50 }]).length).toBeLessThan(3000);
});

test("a business and its advert are approved before anybody sees them, and a change waits again", async () => {
  const owner = await t.signIn("New Painter");
  expect((await owner.get("/me/business")).body).toMatchObject({ open: true, business: null });
  expect((await owner.post("/me/business/adverts", advert())).status).toBe(404);
  const saved = await owner.put("/me/business", PAINTER);
  expect(saved.body.state).toBe("checking");
  expect((await t.client().get(`/businesses/${saved.body.id}`)).status).toBe(404);
  // Only an administrator approves a business.
  const decision = { approve: true, reason: "A real business", seen: new Date(0).toISOString() };
  expect((await reviewer.post(`/staff/businesses/${saved.body.id}/decision`, decision)).status).toBe(403);
  // The business changed after the administrator had looked.
  expect((await admin.post(`/staff/businesses/${saved.body.id}/decision`, decision)).body.code).toBe("WRONG_STEP");
  await decideBusiness(saved.body.id);
  expect((await t.client().get(`/businesses/${saved.body.id}`)).body.name).toBe("Rang Painters");

  const { id } = (await owner.post("/me/business/adverts", advert())).body;
  const raw = (data: Buffer) =>
    owner.put(`/me/business/adverts/${id}/picture`, data, { "content-type": "application/octet-stream" });
  const { picture: first } = (await raw(await picture())).body;
  expect(first).toMatch(/advert-1600\.webp$/);
  // A phone and a small box ask for smaller ones, whose names the website knows.
  const file = (name: string) => t.client().get(first.replace("/v1", "").replace("1600", name));
  for (const name of ["480", "960", "tall", "1600"]) {
    expect((await file(name)).headers["content-type"]).toBe("image/webp");
  }
  expect((await raw(Buffer.from("no picture"))).status).toBe(422);
  await raw(await picture());
  expect((await file("480")).status).toBe(404);
  expect(await shown()).toEqual([]);
  await rows("update campaign set status = 'checking' where id = $1", [id]);
  // Paid and in front of a reviewer: nothing of it can change any more.
  expect((await raw(await picture())).body.code).toBe("WRONG_STEP");
  await reviewer.post(`/staff/campaigns/${id}/decision`, { approve: true, reason: "Fits the rules" });
  expect(await shown()).toMatchObject([{ id, headline: "Your walls like new", business: "Rang Painters" }]);

  await owner.put("/me/business", { ...PAINTER, website: "https://other.example" });
  expect(await shown()).toEqual([]);
  await decideBusiness(saved.body.id);
  expect(await shown()).toHaveLength(1);
  // After a month somebody looks at the website again.
  const queue = async () =>
    (await admin.get("/staff/queues/businesses")).body.items.map((row: { id: string }) => row.id);
  expect(await queue()).not.toContain(saved.body.id);
  await rows("update business set website_seen_at = now() - interval '31 days' where id = $1", [saved.body.id]);
  expect(await queue()).toContain(saved.body.id);
  await stop(id);
});

test("it shows only inside its circles, at most five at once, and never by the pin of a property", async () => {
  const far = await running("Far Painter", {
    areas: [{ name: "Far", latitude: place.latitude + 0.5, longitude: place.longitude, km: 5 }],
  });
  expect(await shown()).toEqual([]);
  const near = [];
  for (const name of ["One", "Two", "Three", "Four", "Five", "Six"]) near.push(await running(`${name} Painter`));
  const items = await shown();
  expect(items).toHaveLength(5);
  expect(items.map((item: { id: string }) => item.id)).not.toContain(far.id);
  expect(JSON.stringify(items)).not.toContain("9826012345");
  for (const { id } of [far, ...near]) await stop(id);
});

test("a view and a click count once a day for one person and are charged apart", async () => {
  const { owner, id } = await running("Counted Painter");
  const [{ token }] = await shown();
  const visitor = t.client();
  const see = (who: Client | typeof visitor = visitor) => who.post(`/adverts/${id}/seen`, { token }, BROWSER);
  const click = (who: Client | typeof visitor = visitor, key = token) =>
    who.post(`/adverts/${id}/click`, { token: key }, BROWSER);
  await see();
  await see();
  expect((await click()).body.url).toBe("https://rang.example");
  await click();
  expect(await dayOf(id)).toEqual({ views: 1, clicks: 1, spent: 310 });
  // Neither the advertiser, a robot nor a made-up token counts, and each still gets where it goes.
  expect((await click(owner)).status).toBe(200);
  expect((await visitor.post(`/adverts/${id}/click`, { token }, { "user-agent": "Googlebot/2.1" })).status).toBe(200);
  expect((await click(t.client(), "0".repeat(32))).status).toBe(200);
  expect(await dayOf(id)).toEqual({ views: 1, clicks: 1, spent: 310 });
  const mine = (await owner.get("/campaigns")).body.items.find((item: { id: string }) => item.id === id);
  expect(mine).toMatchObject({ views: 1, clicks: 1, spentPaise: 310, headline: "Your walls like new" });
  await stop(id);
});

test("an advert that pays for clicks alone shows for free and stops when the next click has no money", async () => {
  const { id } = await running("Click Painter", { pays: "clicks", opens: "phone" });
  const [{ token }] = await shown();
  await t.client().post(`/adverts/${id}/seen`, { token }, BROWSER);
  expect(await dayOf(id)).toEqual({ views: 1, clicks: 0, spent: 0 });
  expect((await t.client().post(`/adverts/${id}/click`, { token }, BROWSER)).body.url).toBe("tel:+919826012345");
  expect((await dayOf(id)).spent).toBe(300);
  await rows("update campaign set spent_paise = budget_paise - 299 where id = $1", [id]);
  expect(await shown()).toEqual([]);
  await stop(id);
});

test("contacts stand only in their own fields, and a click needs what it opens", async () => {
  const owner = await t.signIn("Strict Painter");
  const bad = await owner.put("/me/business", { ...PAINTER, about: "Call 98765 43210 for a price" });
  expect(bad.body.problems.about.code).toBe("contact_in_text");
  expect((await owner.put("/me/business", { ...PAINTER, website: "http://plain.example" })).status).toBe(400);
  expect((await owner.put("/me/business", { ...PAINTER, category: "lawyer" })).status).toBe(400);
  await owner.put("/me/business", { ...PAINTER, phone: null });
  const missing = await owner.post("/me/business/adverts", advert({ opens: "phone" }));
  expect(missing.body.problems.opens.code).toBe("add_first");
  const words = await owner.post("/me/business/adverts", advert({ headline: "WhatsApp us" }));
  expect(words.body.problems.headline.code).toBe("contact_in_text");
  // A circle around a hidden pin says nothing. The one around the locality counts it.
  const seller = await t.signIn("Hidden Pin");
  const { offerId, propertyId } = await make.live(seller, { property: await make.home(await make.spot("Saddu")) });
  await rows(
    "insert into offer_day (offer_id, views) values ($1, 700) on conflict (offer_id, day) do update set views = 700",
    [offerId],
  );
  await rows("update property set latitude = 21.9, longitude = 82.9 where id = $1", [propertyId]);
  await buildSearch(make.worker);
  await rows("update search_row set latitude = 21.3, longitude = 81.7, exact_place = false where property_id = $1", [
    propertyId,
  ]);
  const estimate = async (latitude: number, longitude: number) =>
    (await owner.post("/me/business/estimate", { areas: [{ name: "Here", latitude, longitude, km: 0.5 }] })).body.views;
  expect(await estimate(21.9, 82.9)).toBe(0);
  expect(await estimate(21.3, 81.7)).toBeGreaterThanOrEqual(700);
});

test("nothing of it is there while advertising is switched off", async () => {
  const { id, business } = await running("Off Painter");
  await rows("update product_setting set enabled = false where name = 'advertising'");
  try {
    expect(await shown()).toEqual([]);
    expect((await t.client().get("/businesses")).body).toEqual({ open: false, items: [] });
    expect((await t.client().get(`/businesses/${business}`)).status).toBe(404);
    const owner = await t.signIn("Late Painter");
    expect((await owner.put("/me/business", PAINTER)).body.code).toBe("SWITCHED_OFF");
  } finally {
    await rows("update product_setting set enabled = true where name = 'advertising'");
  }
  expect((await t.client().get("/businesses?category=painter")).body.items).toMatchObject([{ id: business }]);
  await stop(id);
});

test("each place for adverts is closed until an administrator opens it", async () => {
  const places = async () => (await t.client().get("/local-adverts")).body.places;
  expect(await places()).toEqual({ sides: false, banner: false, popup: false });
  const turn = (name: string, enabled: boolean, who = admin) =>
    who.put(`/staff/features/${name}`, { enabled, reason: "Trying the places" });
  expect((await turn("advert_popup", true, reviewer)).status).toBe(403);
  expect((await turn("advert_popup", true)).status).toBe(200);
  expect(await places()).toEqual({ sides: false, banner: false, popup: true });
  await turn("advertising", false);
  expect(await places()).toEqual({ sides: false, banner: false, popup: false });
  await turn("advertising", true);
  await turn("advert_popup", false);
});

test("without a payment company an advert goes from its owner to a reviewer", async () => {
  const owner = await t.signIn("Unpaid Painter");
  const { id: business } = (await owner.put("/me/business", { ...PAINTER, name: "Unpaid Painter" })).body;
  await decideBusiness(business);
  const { id } = (await owner.post("/me/business/adverts", advert())).body;
  const other = await t.signIn("Somebody else");
  expect((await other.post(`/me/business/adverts/${id}/send`, {})).status).toBe(409);
  expect((await owner.post(`/me/business/adverts/${id}/send`, {})).body.status).toBe("checking");
  expect((await owner.post(`/me/business/adverts/${id}/send`, {})).status).toBe(409);
  const mine = async () => (await shown()).some((one: { id: string }) => one.id === id);
  expect(await mine()).toBe(false);
  await reviewer.post(`/staff/campaigns/${id}/decision`, { approve: true, reason: "Fits the rules" });
  expect(await mine()).toBe(true);
  await stop(id);
});
