import { afterAll, beforeAll, expect, test } from "vitest";
import { checkLandAppointments } from "../../src/clock/live-checks.ts";
import { endSilentCalls } from "../../src/modules/calls.ts";
import { processMedia } from "../../src/processing.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker, picture } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let reviewer: Client;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  [reviewer] = await make.reviewers();
  await sql(`update state_rule_set set rules = jsonb_set(rules, '{landChecks}', '"both"')`);
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const sql = (text: string, values: unknown[] = []) => t.owner.query(text, values);
const hours = (count: number) => new Date(Date.now() + count * 3_600_000).toISOString();
let khasra = 0;

/** A plot with everything but its live checks. */
async function plot(name: string, status = "checking") {
  const seller = await t.signIn(name);
  const property = await make.plot(`610/${++khasra}`);
  const made = await make.live(seller, { property, landChecks: false });
  expect(made.status).toBe(status);
  return { seller, ...made };
}

const notices = async (who: Client) =>
  (await who.get("/me/notifications")).body.items.map((item: { template: string }) => item.template) as string[];

/** The record of a visit: two photos taken there and the position of the phone at the pin. */
async function recordVisit(visitId: string, offerId: string) {
  for (let i = 0; i < 2; i++) {
    const data = await picture();
    const made = await reviewer.post(`/staff/site-visits/${visitId}/photos`, { bytes: data.length });
    await make.upload(reviewer, "media", made.body.id, data);
    await processMedia(make.worker, made.body.id);
  }
  const { rows } = await sql(
    "select p.latitude, p.longitude from offer o join property p on p.id = o.property_id where o.id = $1",
    [offerId],
  );
  const done = await reviewer.post(`/staff/site-visits/${visitId}/complete`, {
    result: "passed",
    reason: "Walked the boundary",
    position: { latitude: rows[0].latitude, longitude: rows[0].longitude, accuracyM: 8 },
  });
  expect(done.status).toBe(200);
}

const visit = async (seller: Client, offerId: string) =>
  recordVisit(await make.book(seller, offerId, "site-visits"), offerId);

async function withLandChecks(value: string, work: () => Promise<void>) {
  const set = (wanted: string) =>
    sql("update state_rule_set set rules = jsonb_set(rules, '{landChecks}', to_jsonb($1::text))", [wanted]);
  await set(value);
  try {
    await work();
  } finally {
    await set("both");
  }
}

test("a plot goes live through offered times, a call and then a visit", async () => {
  const { seller, offerId } = await plot("Whole road");
  const early = await seller.post(`/offers/${offerId}/site-visits`, { times: [hours(30)] });
  expect(early.body.code).toBe("WRONG_STEP");

  const times = [hours(5), hours(2)];
  const asked = await seller.post(`/offers/${offerId}/live-video`, { times });
  expect(asked.status).toBe(201);
  const id = asked.body.id;
  const other = await reviewer.post(`/staff/live-video/${id}/accept`, { at: hours(9) });
  expect(other.body.problems.at.code).toBe("wrong_choice");
  expect((await reviewer.post(`/staff/live-video/${id}/call`)).body.code).toBe("WRONG_STEP");
  expect((await reviewer.post(`/staff/live-video/${id}/accept`, { at: times[1] })).status).toBe(200);
  expect(await notices(seller)).toContain("visit_confirmed");
  await checkLandAppointments(make.worker);
  expect(await notices(seller)).toContain("video_soon");
  expect(await notices(reviewer)).toContain("video_soon");
  // Too early for the call.
  expect((await seller.post(`/offers/${offerId}/live-video/call`)).body.code).toBe("WRONG_STEP");

  await make.bringNow(id);
  const rung = await seller.post(`/offers/${offerId}/live-video/call`);
  expect(rung.status).toBe(201);
  expect((await reviewer.post(`/staff/live-video/${id}/call`)).body.id).toBe(rung.body.id);
  expect((await reviewer.post(`/calls/${rung.body.id}/answer`)).body.outcome).toBe("answered");

  const bare = await make.videoResult(offerId, { position: undefined, cornersSeen: 2, papersShown: [] });
  const refused = await reviewer.post(`/staff/live-video/${id}/complete`, bare);
  expect(Object.keys(refused.body.problems).sort()).toEqual(["cornersSeen", "papersShown", "position"]);
  const passed = await reviewer.post(`/staff/live-video/${id}/complete`, await make.videoResult(offerId));
  expect(passed.body).toEqual({ result: "passed", status: "checking" });
  const { rows } = await sql(
    `select position, checklist, expires_at > now() + interval '11 months' as year,
       (select ended_at is not null from call_record where live_video_check_id = c.id) as ended
     from live_video_check c where id = $1`,
    [id],
  );
  expect(rows[0]).toMatchObject({
    position: { metresFromPin: 0 },
    checklist: { cornersSeen: 4, papersShown: ["Sale deed"] },
    year: true,
    ended: true,
  });

  await visit(seller, offerId);
  expect(await make.statusOf(offerId)).toBe("live");
  const listed = (await seller.get(`/offers/${offerId}/live-checks`)).body;
  expect(listed).toMatchObject({ needs: "both", mayBook: { video: false, visit: false } });
  expect(listed.items.map((item: { kind: string; result: string }) => [item.kind, item.result])).toEqual([
    ["video", "passed"],
    ["visit", "passed"],
  ]);
});

test("times follow the limits of a visit, and only the parties may act", async () => {
  const { seller, offerId } = await plot("Limits");
  const soon = await seller.post(`/offers/${offerId}/live-video`, { at: hours(0.1) });
  expect(soon.status).toBe(400);
  expect((await seller.post(`/offers/${offerId}/live-video`, {})).body.problems.times.code).toBe("needed");
  const stranger = await t.signIn("Stranger");
  expect((await stranger.post(`/offers/${offerId}/live-video`, { at: hours(2) })).body.code).toBe("NOT_FOUND");
  expect((await seller.post(`/staff/live-video/${crypto.randomUUID()}/cancel`, { reason: "No" })).status).toBe(403);

  const home = await t.signIn("Home owner");
  const house = await make.live(home);
  expect((await home.post(`/offers/${house.offerId}/live-video`, { at: hours(2) })).body.code).toBe("WRONG_STEP");

  // Moving and cancelling before the time.
  const id = await make.book(seller, offerId, "live-video");
  const moved = await seller.post(`/offers/${offerId}/live-video`, { at: hours(48) });
  expect(moved.body.id).toBe(id);
  expect(await notices(reviewer)).toContain("video_times");
  const { rows } = await sql("select accepted_at from live_video_check where id = $1", [id]);
  expect(rows[0].accepted_at).toBeNull();
  expect((await seller.post(`/offers/${offerId}/live-video/cancel`)).status).toBe(204);
  expect((await seller.post(`/offers/${offerId}/live-video/cancel`)).body.code).toBe("WRONG_STEP");
  expect((await seller.post(`/offers/${offerId}/live-video`, { at: hours(2) })).body.id).not.toBe(id);
});

test("a missed call leaves no pass, and a new time can be taken", async () => {
  const { seller, offerId } = await plot("Missed");
  const id = await make.book(seller, offerId, "live-video");
  await make.bringNow(id);
  const rung = await reviewer.post(`/staff/live-video/${id}/call`);
  await sql("update call_record set started_at = now() - interval '2 minutes' where id = $1", [rung.body.id]);
  await endSilentCalls(make.worker);
  const call = await sql("select outcome from call_record where id = $1", [rung.body.id]);
  expect(call.rows[0].outcome).toBe("missed");
  const pass = await reviewer.post(`/staff/live-video/${id}/complete`, await make.videoResult(offerId));
  expect(pass.body.code).toBe("WRONG_STEP");

  const during = await seller.post(`/offers/${offerId}/live-video`, { at: hours(5) });
  expect(during.body.code).toBe("VISIT_STARTED");
  expect((await seller.post(`/offers/${offerId}/live-video/cancel`)).body.code).toBe("VISIT_STARTED");
  await sql("update live_video_check set scheduled_at = now() - interval '2 hours' where id = $1", [id]);
  expect((await seller.post(`/offers/${offerId}/live-video`, { at: hours(5) })).body.id).toBe(id);

  // Staff clear a missed appointment at any time.
  await reviewer.post(`/staff/live-video/${id}/accept`, {
    at: (await reviewer.get(`/staff/live-video/${id}`)).body.scheduledAt,
  });
  await make.bringNow(id);
  const cleared = await reviewer.post(`/staff/live-video/${id}/cancel`, { reason: "Nobody answered" });
  expect(cleared.status).toBe(204);
  expect(await notices(seller)).toContain("visit_cancelled");
  expect((await make.passVideo(seller, offerId)).body.result).toBe("passed");
});

test("a seller is told before a live check ends, and the land goes back when it has", async () => {
  const { seller, offerId } = await plot("Ending");
  await make.passVideo(seller, offerId);
  await visit(seller, offerId);
  expect(await make.statusOf(offerId)).toBe("live");

  await sql("update live_video_check set expires_at = now() + interval '20 days' where offer_id = $1", [offerId]);
  await make.evaluate(offerId);
  await checkLandAppointments(make.worker);
  await checkLandAppointments(make.worker);
  expect((await notices(seller)).filter((template) => template === "check_ends_soon")).toHaveLength(1);
  const renewal = (await seller.get(`/offers/${offerId}/live-checks`)).body.mayBook;
  expect(renewal).toEqual({ video: true, visit: false });

  for (const table of ["live_video_check", "offer_check"]) {
    const only = table === "offer_check" ? " and kind = 'live_video'" : "";
    await sql(`update ${table} set expires_at = now() - interval '1 minute' where offer_id = $1${only}`, [offerId]);
  }
  await checkLandAppointments(make.worker);
  expect(await make.statusOf(offerId)).toBe("checking");
  await make.passVideo(seller, offerId);
  expect(await make.statusOf(offerId)).toBe("live");
});

test("the rule set can ask for the video call only, and for a visit when a reviewer is in doubt", () =>
  withLandChecks("video", async () => {
    const { seller, offerId } = await plot("Video only");
    await make.passVideo(seller, offerId);
    expect(await make.statusOf(offerId)).toBe("live");
    const asked = await reviewer.post(`/staff/offers/${offerId}/live-check`, { reason: "No boundary seen" });
    expect(asked.body).toEqual({ status: "checking" });
    await visit(seller, offerId);
    expect(await make.statusOf(offerId)).toBe("live");
  }));

test("the rule set can ask for the visit only, which then needs no call first", () =>
  withLandChecks("visit", async () => {
    const { seller, offerId } = await plot("Visit only");
    await visit(seller, offerId);
    expect(await make.statusOf(offerId)).toBe("live");
  }));

test("the rule set can take either of the two", () =>
  withLandChecks("either", async () => {
    const first = await plot("Either visit");
    await visit(first.seller, first.offerId);
    expect(await make.statusOf(first.offerId)).toBe("live");
    const second = await plot("Either video");
    await make.passVideo(second.seller, second.offerId);
    expect(await make.statusOf(second.offerId)).toBe("live");
  }));

test("the rule set can leave it to the reviewer, who asks for one of the two in a case of doubt", () =>
  withLandChecks("asked", async () => {
    const { seller, offerId } = await plot("Asked", "live");
    const before = (await seller.get(`/offers/${offerId}/live-checks`)).body;
    expect(before).toMatchObject({ needs: null, asked: null, mayBook: { video: false, visit: true } });
    expect((await reviewer.get(`/staff/offers/${offerId}/summary`)).body.mayAskCheck).toBe(true);
    expect((await seller.post(`/staff/offers/${offerId}/live-check`, { reason: "No boundary seen" })).status).toBe(403);

    const asked = await reviewer.post(`/staff/offers/${offerId}/live-check`, { reason: "No boundary seen" });
    expect(asked.body).toEqual({ status: "checking" });
    expect(await notices(seller)).toContain("live_check_asked");
    const again = await reviewer.post(`/staff/offers/${offerId}/live-check`, { reason: "No boundary seen" });
    expect(again.body.code).toBe("WRONG_STEP");
    const after = (await seller.get(`/offers/${offerId}/live-checks`)).body;
    expect(after).toMatchObject({ needs: "either", asked: "No boundary seen", mayBook: { video: true, visit: true } });
    await make.passVideo(seller, offerId);
    expect(await make.statusOf(offerId)).toBe("live");
  }));

test("a check cannot be asked for where the state decides for all land, or for a home", async () => {
  const { offerId } = await plot("Not asked");
  const land = await reviewer.post(`/staff/offers/${offerId}/live-check`, { reason: "No boundary seen" });
  expect(land.body.code).toBe("WRONG_STEP");
  await withLandChecks("asked", async () => {
    const home = await make.live(await t.signIn("Home of doubt"));
    const refused = await reviewer.post(`/staff/offers/${home.offerId}/live-check`, { reason: "No boundary seen" });
    expect(refused.body.code).toBe("WRONG_STEP");
  });
});

test("when both are asked, one is not enough", async () => {
  const { seller, offerId } = await plot("Both");
  await make.passVideo(seller, offerId);
  expect(await make.statusOf(offerId)).toBe("checking");
});

test("of two reviewers who act at once on one check only one is heard", async () => {
  const [one, two] = await make.reviewers();
  const { seller, offerId } = await plot("Two at once");
  const at = hours(2);
  const { id } = (await seller.post(`/offers/${offerId}/live-video`, { times: [at] })).body;
  // Holds the offer, so that both requests have begun before either goes on.
  const together = async (requests: (() => ReturnType<Client["post"]>)[]) => {
    const holder = await t.owner.connect();
    try {
      await holder.query("begin");
      await holder.query("select 1 from offer where id = $1 for update", [offerId]);
      const replies = requests.map((send) => send());
      const waiting = async () =>
        (
          await sql(
            "select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()",
          )
        ).rows[0].n;
      await expect.poll(waiting, { timeout: 10_000 }).toBeGreaterThanOrEqual(requests.length);
      await holder.query("commit");
      return (await Promise.all(replies)).map(({ status }) => status).sort((a, b) => a - b);
    } finally {
      holder.release();
    }
  };
  const accept = (who: Client) => () => who.post(`/staff/live-video/${id}/accept`, { at });
  expect(await together([accept(one), accept(two)])).toEqual([200, 409]);
  expect((await notices(seller)).filter((template) => template === "visit_confirmed")).toHaveLength(1);

  const failed = await make.videoResult(offerId, { result: "failed" });
  const ended = await together([
    () => one.post(`/staff/live-video/${id}/complete`, failed),
    () => two.post(`/staff/live-video/${id}/cancel`, { reason: "Nobody came" }),
  ]);
  expect(ended.filter((status) => status === 409)).toHaveLength(1);
  const { rows } = await sql("select result, cancelled_at from live_video_check where id = $1", [id]);
  expect(rows[0].result === "failed").toBe(rows[0].cancelled_at === null);
});
