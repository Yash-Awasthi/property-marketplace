import { afterAll, beforeAll, expect, test } from "vitest";
import { SESSION_COOKIE } from "../src/http.ts";
import { switches } from "../src/settings.ts";
import { type Client, newPhone, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let first: Client;
let second: Client;
let places: string[];
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  [first, second] = await make.reviewers();
  const { rows } = await t.owner.query("select id from locality where kind = 'locality' order by name_en limit 12");
  places = rows.map((row) => row.id);
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const review = (more: object = {}) => ({
  water: 4,
  power: 2,
  body: "Water comes twice a day and the lanes are calm.",
  lives: "now",
  fromYear: 2020,
  ...more,
});
const path = (place: string) => `/localities/${place}/reviews`;
const listed = async (place: string) => (await t.client().get(path(place))).body;
const write = (who: Client, place: string, more?: object) => who.put(`${path(place)}/mine`, review(more));

test("no average, and no rating, until enough reviews rate the same thing", async () => {
  const place = places[0]!;
  for (let at = 0; at < 4; at++) {
    const made = await write(await t.signIn(`Neha ${at} Verma`), place);
    expect(made.body).toMatchObject({ state: "shown", knownBy: "own_word", water: 4 });
  }
  const four = await listed(place);
  expect(four).toMatchObject({ count: 4, averages: { water: null, power: null } });
  expect(four.items.map((item: { water: number | null; power: number | null }) => [item.water, item.power])).toEqual(
    Array(4).fill([null, null]),
  );
  expect(four.items[0]).toMatchObject({ author: "Neha", lives: "now", fromYear: 2020 });
  expect(Object.keys(four.items[0])).not.toContain("authorId");

  await write(await t.signIn("Ravi"), place, { power: null, noise: 1 });
  const five = await listed(place);
  expect(five.averages).toEqual({ water: 4, power: null, noise: null, roads: null, safety: null, transport: null });
  expect(five.items.every((item: { water: number; power: number | null }) => item.water === 4 && !item.power)).toBe(
    true,
  );
});

test("of ten accounts on one device only two are shown, the rest wait for a reviewer", async () => {
  const place = places[1]!;
  const states: string[] = [];
  // One device keeps the browser mark of sign-in from one account to the next.
  const device = t.client();
  for (let at = 0; at < 10; at++) {
    const phone = newPhone();
    await device.post("/auth/codes", { contact: phone });
    const person = { contact: phone, code: t.codeFor(phone), name: `Device ${at}`, adult: true, language: "en" };
    const cookies = String((await device.post("/auth/sessions", person)).headers["set-cookie"]);
    const session = new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(cookies)![1]!;
    const mark = /known_browser=([^;]+)/.exec(cookies)![1]!;
    const made = await t.client().put(`${path(place)}/mine`, review(), {
      cookie: `${SESSION_COOKIE}=${session}; known_browser=${mark}`,
    });
    states.push(made.body.state);
  }
  expect(states).toEqual(["shown", "shown", ...Array(8).fill("waiting")]);
  expect(await listed(place)).toMatchObject({ count: 2, averages: { water: null } });
  const queue = await first.get("/staff/queues/place-reviews");
  expect(queue.body.items.filter((row: { localityId: string }) => row.localityId === place)).toHaveLength(8);
});

test("unfair words and phone numbers are refused, a bare group word waits for a reviewer", async () => {
  const place = places[2]!;
  const who = await t.signIn("Asha");
  for (const [body, code] of [
    ["Only Brahmin families should take a flat here.", "words"],
    ["Bachelors are not allowed in these lanes.", "words"],
    ["Good water. Call me on 98765 43210 for more.", "contact_in_text"],
  ] as const) {
    const refused = await write(who, place, { body });
    expect(refused.status, body).toBe(400);
    expect(refused.body.problems.body.code, body).toBe(code);
  }
  const made = await write(who, place, { body: "Most neighbours are Jains and the water is good." });
  expect(made.body.state).toBe("waiting");
  // Only the author sees it while it waits.
  expect((await listed(place)).items).toEqual([]);
  expect((await who.get(path(place))).body.items).toEqual([]);
  expect((await who.get(`${path(place)}/mine`)).body.review).toMatchObject({ state: "waiting" });
  const other = await t.signIn("Somebody else");
  expect((await other.get(`${path(place)}/mine`)).body.review).toBeNull();
  // A change does not let it out by itself.
  expect((await write(who, place)).body.state).toBe("waiting");

  const approved = await first.post(`/staff/place-reviews/${made.body.id}/action`, { action: "show", reason: "other" });
  expect(approved.status).toBe(200);
  expect((await listed(place)).items).toHaveLength(1);
});

test("a reported review is hidden with a reason, and a second reviewer answers the appeal", async () => {
  const place = places[3]!;
  const author = await t.signIn("Meena");
  const made = await write(author, place);
  const id = made.body.id as string;
  const report = await t.client().post("/complaints", {
    category: "harassment",
    subjectType: "locality_review",
    subjectId: id,
    description: "It names a neighbour.",
  });
  expect(report.status).toBe(201);

  const hidden = await first.post(`/staff/place-reviews/${id}/action`, { action: "hide", reason: "private_details" });
  expect(hidden.status).toBe(200);
  expect((await listed(place)).items).toEqual([]);
  expect((await author.get(`${path(place)}/mine`)).body.review).toMatchObject({
    state: "hidden",
    hiddenReason: "private_details",
  });
  expect((await write(author, place)).body.code).toBe("WRONG_STEP");
  expect((await author.delete(`${path(place)}/mine`)).body.code).toBe("WRONG_STEP");
  const notices = await t.owner.query(
    "select distinct data from notification where account_id = $1 and template = 'place_review_hidden'",
    [author.id],
  );
  expect(notices.rows[0].data).toMatchObject({ placeId: place });
  const audit = await t.owner.query("select action, reason from audit_event where subject_id = $1", [id]);
  expect(audit.rows).toContainEqual({ action: "locality_review.hide", reason: "private_details" });

  const appeal = await author.post(`/decisions/${id}/appeal`, { reason: "The neighbour is not named anywhere." });
  expect(appeal.status).toBe(201);
  const answer = { outcome: "changed", reason: "Nobody is named" };
  const url = `/staff/complaints/${appeal.body.number}/appeal-decision`;
  expect((await first.post(url, answer)).body.code).toBe("SECOND_PERSON");
  expect((await second.post(url, answer)).status).toBe(200);
  await second.post(`/staff/place-reviews/${id}/action`, { action: "show", reason: "mistake" });
  expect((await listed(place)).items).toHaveLength(1);

  expect((await author.delete(`${path(place)}/mine`)).status).toBe(204);
  expect((await listed(place)).items).toEqual([]);
});

test("a checked offer in the place counts as knowing it, and the person cannot say so", async () => {
  const seller = await t.signIn("Kiran");
  const home = await make.home();
  const offer = await seller.post("/offers", { publicPlace: "1", intent: "sale", sellerRole: "owner", property: home });
  expect((await write(seller, home.localityId, { knownBy: "listing" })).status).toBe(400);
  expect((await write(seller, home.localityId)).body.knownBy).toBe("own_word");
  await t.owner.query("update offer set published_at = now() where id = $1", [offer.body.id]);
  expect((await write(seller, home.localityId, { lives: "before", toYear: 2022 })).body).toMatchObject({
    knownBy: "listing",
    toYear: 2022,
  });
});

test("a person writes a few reviews a month, rates something, and in years that fit", async () => {
  const who = await t.signIn("Busy");
  for (const body of [{ water: null, power: null }, { toYear: 2010, lives: "before" }, { fromYear: 2999 }]) {
    expect((await write(who, places[4]!, body)).status).toBe(400);
  }
  for (const place of places.slice(4, 9)) expect((await write(who, place)).status).toBe(200);
  expect((await write(who, places[9]!)).body.code).toBe("TOO_MANY");
  // A change is not a new review.
  expect((await write(who, places[4]!, { water: 1 })).body.water).toBe(1);
});

test("the switch takes the feature away", async () => {
  const who = await t.signIn("Late");
  switches.placeReviews = false;
  try {
    expect((await t.client().get(path(places[0]!))).body.code).toBe("SWITCHED_OFF");
    expect((await who.get(`${path(places[0]!)}/mine`)).body.code).toBe("SWITCHED_OFF");
    expect((await write(who, places[0]!)).body.code).toBe("SWITCHED_OFF");
    expect((await who.delete(`${path(places[0]!)}/mine`)).body.code).toBe("SWITCHED_OFF");
  } finally {
    switches.placeReviews = true;
  }
});
