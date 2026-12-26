import { stat } from "node:fs/promises";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, expect, test } from "vitest";
import { pathOf } from "../../src/files.ts";
import { processMedia } from "../../src/processing.ts";
import { screener, screenPictures, screenVideo } from "../../src/screening.ts";
import { switches } from "../../src/settings.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker, picture } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let seller: Client;
const usual = screener.picture;
const usualFrames = screener.frames;
const usualCheck = switches.pictureCheck;

/** Marked test pictures: plain red stands for a bad one, plain blue for a doubtful one. */
const marked = async (value: Buffer) => {
  const [red, green, blue] = (await sharp(value).stats()).channels.map((channel) => channel.mean);
  if (green! < 40 && red! > 200 && blue! < 40) return 0.95;
  if (green! < 40 && blue! > 200 && red! < 40) return 0.5;
  return 0.02;
};
const plain = (r: number, g: number, b: number) =>
  sharp({ create: { width: 1200, height: 900, channels: 3, background: { r, g, b } } })
    .jpeg()
    .toBuffer();
const BAD = () => plain(255, 0, 0);
const DOUBTFUL = () => plain(0, 0, 255);

beforeAll(async () => {
  switches.pictureCheck = true;
  t = await startTest();
  make = maker(t);
  seller = await t.signIn("Picture seller");
});
afterEach(() => {
  screener.picture = usual;
  screener.frames = usualFrames;
  switches.peopleLookFirst = false;
  switches.pictureCheck = true;
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const draft = async () => {
  const made = await seller.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
  });
  return made.body.id as string;
};
const row = async (id: string) =>
  (
    await t.owner.query("select state, screening, rejected_reason, screened_by, variants from media where id = $1", [
      id,
    ])
  ).rows[0];
const there = (key: string) =>
  stat(pathOf(key)).then(
    () => true,
    () => false,
  );

test("a harmless picture passes, a doubtful one waits, a bad one is refused", async () => {
  screener.picture = marked;
  const offerId = await draft();
  const good = await make.photo(seller, offerId);
  expect(await row(good)).toMatchObject({ state: "ready", screening: "clear" });
  const doubtful = await make.photo(seller, offerId, await DOUBTFUL());
  expect(await row(doubtful)).toMatchObject({
    state: "checking",
    screening: "doubtful",
    rejected_reason: "looked_at",
  });
  expect(await there(`public/${doubtful}`)).toBe(false);
  const bad = await make.photo(seller, offerId, await BAD());
  expect(await row(bad)).toMatchObject({ state: "rejected", screening: "bad", rejected_reason: "not_suitable" });
  expect(await there(`public/${bad}`)).toBe(false);
  expect(await there(`hidden/${bad}`)).toBe(false);
});

test("without a model files wait, they do not pass", async () => {
  screener.picture = null;
  const id = await make.photo(seller, await draft());
  expect(await row(id)).toMatchObject({ state: "checking", screening: "waiting" });
  expect(await there(`public/${id}`)).toBe(false);
  // A job that comes again changes nothing.
  await processMedia(make.worker, id);
  expect(await row(id)).toMatchObject({ state: "checking", screening: "waiting" });
});

test("a failing model and a video without frames leave the file waiting", async () => {
  screener.picture = async () => {
    throw new Error("model broke");
  };
  expect(await screenPictures([await picture()])).toBe("waiting");
  screener.picture = usual;
  expect(await screenVideo("no-decoder.mp4")).toBe("waiting");
});

test("with the check off a picture is public at once, and no model is asked", async () => {
  expect(usualCheck).toBe(false);
  switches.pictureCheck = false;
  screener.picture = async () => {
    throw new Error("asked");
  };
  screener.frames = async () => {
    throw new Error("asked");
  };
  const id = await make.photo(seller, await draft());
  expect(await row(id)).toMatchObject({ state: "ready", screening: "clear", screened_by: null });
  expect(await there(`public/${id}`)).toBe(true);
  expect(await screenVideo("any.mp4")).toBe("clear");
  switches.peopleLookFirst = true;
  expect(await screenVideo("any.mp4")).toBe("waiting");
});

test("the switch sends every new picture to a person", async () => {
  switches.peopleLookFirst = true;
  const id = await make.photo(seller, await draft());
  expect(await row(id)).toMatchObject({ state: "checking", screening: "waiting" });
});

test("a reviewer sees a waiting picture and lets it pass or refuses it", async () => {
  screener.picture = marked;
  const offerId = await draft();
  const first = await make.photo(seller, offerId, await DOUBTFUL());
  const second = await make.photo(seller, offerId, await DOUBTFUL());
  const [reviewer] = await make.reviewers();
  expect((await seller.get("/staff/pictures")).status).toBe(403);
  const { items } = (await reviewer.get("/staff/pictures")).body;
  const item = items.find((found: { id: string }) => found.id === first);
  const address = item.files[0].replace("/v1", "");
  expect((await reviewer.get(address)).status).toBe(200);
  expect((await seller.get(address)).status).toBe(403);

  expect((await reviewer.post(`/staff/media/${first}/look`, { result: "passed" })).status).toBe(200);
  expect(await row(first)).toMatchObject({ state: "ready", screening: "clear", screened_by: reviewer.id });
  const { variants } = await row(first);
  expect((await t.client().get(variants[0].url.replace("/v1", ""))).status).toBe(200);

  await reviewer.post(`/staff/media/${second}/look`, { result: "failed", reason: "Not a picture of a property" });
  expect(await row(second)).toMatchObject({ state: "rejected", screening: "bad", rejected_reason: "not_suitable" });
  expect((await reviewer.post(`/staff/media/${second}/look`, { result: "passed" })).body.code).toBe("WRONG_STEP");
});

test("a new tour address waits for staff, and a known one does not", async () => {
  const link = "https://my.matterport.com/show/?m=abcdefgh123";
  const add = async () =>
    (await seller.post(`/offers/${await draft()}/media`, { kind: "hosted_tour", link })).body as {
      id: string;
      state: string;
    };
  const first = await add();
  expect(first.state).toBe("checking");
  const [reviewer] = await make.reviewers();
  await reviewer.post(`/staff/media/${first.id}/look`, { result: "passed" });
  expect((await add()).state).toBe("ready");

  // Its label is new, and is checked like every other.
  switches.pictureCheck = false;
  const { offerId, status } = await make.live(seller);
  expect(status).toBe("live");
  const labelled = { kind: "hosted_tour", link, label: "Call 98261 98261" };
  expect((await seller.post(`/offers/${offerId}/media`, labelled)).body.state).toBe("ready");
  expect(await make.statusOf(offerId)).toBe("checking");
});
