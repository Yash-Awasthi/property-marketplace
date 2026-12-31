import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { buildSearch } from "../src/clock/search-row.ts";
import { env } from "../src/env.ts";
import { refreshPages } from "../src/public-change.ts";
import { writeViews } from "../src/views.ts";
import { startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

const SECRET = "a-secret-that-only-these-tests-know";

let t: Test;
let make: ReturnType<typeof maker>;

/** A website server that notes what it is told, and can be switched off. */
function website() {
  const seen: string[][] = [];
  const state = { up: true };
  const server: Server = createServer(async (request, response) => {
    let text = "";
    for await (const part of request) text += part;
    if (!state.up) return void response.writeHead(503).end();
    if (request.headers.authorization !== `Bearer ${SECRET}`) return void response.writeHead(404).end();
    seen.push(JSON.parse(text).names);
    response.writeHead(204).end();
  });
  return {
    seen,
    state,
    server,
    start: () =>
      new Promise<string>((done) =>
        server.listen(0, "127.0.0.1", () => done(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)),
      ),
  };
}

const first = website();
const second = website();
const before = { address: env.WEB_ADDRESS, secret: env.REFRESH_SECRET };

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  env.WEB_ADDRESS = [await first.start(), await second.start()];
  env.REFRESH_SECRET = SECRET;
});
afterAll(async () => {
  env.WEB_ADDRESS = before.address;
  env.REFRESH_SECRET = before.secret;
  first.server.close();
  second.server.close();
  await make.stop();
  await t.stop();
});
beforeEach(async () => {
  await buildSearch(make.worker);
  await forget();
});
const forget = () => t.owner.query("delete from pgboss.job where name = 'pages.refresh'");

const queued = async () => {
  const { rows } = await t.owner.query("select data from pgboss.job where name = 'pages.refresh'");
  return new Set<string>(rows.flatMap((row) => row.data.names));
};
const placesOf = async (propertyId: string) => {
  const { rows } = await t.owner.query(
    `with recursive above as (
       select l.id, l.parent_id from property p join locality l on l.id = p.locality_id where p.id = $1
       union select l.id, l.parent_id from above a join locality l on l.id = a.parent_id
     ) select id from above`,
    [propertyId],
  );
  return rows.map((row) => `place:${row.id}`);
};
const alarm = async () =>
  (await t.owner.query("select error, started_at from system_run where name = 'pages.refresh'")).rows[0];

test("a change names the property at once, and the new rows the places and, when one appears or leaves, the lists", async () => {
  const seller = await t.signIn("Seller");
  const { offerId, propertyId } = await make.live(seller);
  const page = `property:${propertyId}`;
  const places = await placesOf(propertyId);
  expect(places.length).toBeGreaterThan(1);
  expect([...(await queued())]).toEqual([page]);
  /** What the rows of one more build name. */
  const built = async () => {
    await forget();
    await buildSearch(make.worker);
    return [...(await queued())];
  };
  expect(await built()).toEqual(expect.arrayContaining(["lists", page, ...places]));

  await t.owner.query("update offer set price_paise = price_paise + 100 where id = $1", [offerId]);
  const dearer = await built();
  expect(dearer).toEqual(expect.arrayContaining(places));
  expect(dearer).not.toContain("lists");

  await forget();
  await seller.post(`/offers/${offerId}/close`, { reason: "withdrawn" });
  expect([...(await queued())]).toEqual([page]);
  expect(await built()).toEqual(expect.arrayContaining(["lists", page, ...places]));
});

test("nothing is queued when no website is named", async () => {
  const named = env.WEB_ADDRESS;
  env.WEB_ADDRESS = [];
  await make.live(await t.signIn("Seller"));
  env.WEB_ADDRESS = named;
  expect([...(await queued())]).toEqual([]);
});

test("the job is done only when every website server has answered", async () => {
  second.state.up = false;
  await expect(refreshPages(make.worker, ["lists", "lists"])).rejects.toThrow("no answer");
  expect(first.seen.at(-1)).toEqual(["lists"]);
  const down = await alarm();
  expect(down.error).toContain(env.WEB_ADDRESS[1]);

  // The alarm counts from the first failure.
  await expect(refreshPages(make.worker, ["lists"])).rejects.toThrow();
  expect((await alarm()).started_at).toEqual(down.started_at);

  second.state.up = true;
  await refreshPages(make.worker, ["lists"]);
  expect(second.seen.at(-1)).toEqual(["lists"]);
  expect(await alarm()).toEqual({ error: null, started_at: null });
});

test("the browser learns its saved mark, and its view is counted", async () => {
  const { offerId, propertyId } = await make.live(await t.signIn("Seller"));
  const buyer = await t.signIn("Buyer");
  const url = `/properties/${propertyId}/mine`;
  const agent = { "user-agent": "Mozilla/5.0" };
  expect((await buyer.get(url, agent)).body).toEqual({ saved: false, views: 1 });
  await buyer.put(`/me/saved/${propertyId}`);
  expect((await buyer.get(url, agent)).body).toEqual({ saved: true, views: 1 });
  expect((await t.client().get(url, agent)).body).toEqual({ saved: false });
  await writeViews(t.db);
  const { rows } = await t.owner.query("select sum(views)::int as views from offer_day where offer_id = $1", [offerId]);
  expect(rows[0].views).toBe(2);
});
