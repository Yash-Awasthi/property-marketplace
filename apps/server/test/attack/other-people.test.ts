/**
 * A stranger who is a checked seller with an office and a live listing sends every request that names a record of
 * somebody else. Each must be refused and change nothing. The owner then sends the same, which shows that the
 * request was right and only the asker was wrong.
 */
import { afterAll, beforeAll, expect, test } from "vitest";
import { standIn, useCompany } from "../../src/payment-company.ts";
import { phones } from "../../src/phone-calls.ts";
import { settings, switches } from "../../src/settings.ts";
import { startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";
import { tablesByKind } from "../row-rules.ts";
import { attacksOn } from "./attacks.ts";
import { makeWorld, requests, send, type World } from "./world.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let w: World;
let attacks: ReturnType<typeof attacksOn>;
/** The names alone, which the list of tests needs before anything is made. */
const NAMES = Object.keys(attacksOn({} as Test, {} as typeof make, {} as World));
const before = { ...switches };
const { silentSeconds } = settings.calls;
beforeAll(async () => {
  Object.assign(switches, { payments: true, phoneCalls: true });
  // The server ends a silent call by itself, which would look like something that the stranger did.
  Object.assign(settings.calls, { silentSeconds: 86_400 });
  useCompany(standIn());
  phones.use({
    name: "stand-in",
    connect: async (ask) => ({ reference: `call-${ask.ourId}` }),
    state: async () => ({ state: "ringing", seconds: null }),
    end: async () => ({ ended: true }),
    notice: () => null,
  });
  t = await startTest();
  make = maker(t);
  w = await makeWorld(t, make);
  attacks = attacksOn(t, make, w);
}, 180_000);
afterAll(async () => {
  Object.assign(switches, before);
  Object.assign(settings.calls, { silentSeconds });
  useCompany(null);
  phones.use(null);
  await make.stop();
  await t.stop();
});

/** They name something public, or an entry of the asker's own list. A land record is shown without its owners. */
const NOTHING_PRIVATE = new Set([
  "GET /properties/{id}/land-record",
  "POST /offers/{id}/conversations",
  "POST /properties/{id}/claim",
  "POST /properties/{id}/corrections",
  "POST /states/{code}/interest",
  "PUT /me/blocks/{id}",
  "DELETE /me/blocks/{id}",
  "PUT /me/saved/{id}",
  "DELETE /me/saved/{id}",
  "GET /localities/{id}/reviews/mine",
  "PUT /localities/{id}/reviews/mine",
  "DELETE /localities/{id}/reviews/mine",
]);

test("every request of a signed-in person that names a record is tried here", () => {
  const all = requests();
  const named = all.filter(
    ({ path, who }) => path.includes("{") && !path.startsWith("/staff/") && /signed in/i.test(who),
  );
  expect(named.length).toBeGreaterThan(90);
  expect(named.map(({ name }) => name).filter((name) => !(NAMES.includes(name) || NOTHING_PRIVATE.has(name)))).toEqual(
    [],
  );
  const known = new Set(all.map(({ name }) => name));
  expect([...NAMES, ...NOTHING_PRIVATE].filter((name) => !known.has(name))).toEqual([]);
});

/** One sum for each table, over the rows that do not name the stranger. */
let sums: string | undefined;
async function kept(): Promise<Record<string, string>> {
  sums ??= (await tablesByKind(t.owner))
    // Counts of requests, by address and account.
    .filter(({ name }) => name !== "rate_limit")
    .map(
      ({ name }) =>
        `select '${name}' as name, md5(string_agg(md5(r::text), '' order by md5(r::text))) as sum
         from ${name} r where r::text not like '%' || $1 || '%'`,
    )
    .join(" union all ");
  const { rows } = await t.owner.query(sums, [w.stranger.id]);
  return Object.fromEntries(rows.map(({ name, sum }) => [name, sum]));
}

test.each(NAMES)("%s", async (name) => {
  const method = name.split(" ")[0]!;
  const { path, body, headers, stranger = "NOT_FOUND" } = await attacks[name]!(w.mine.stranger);
  const was = await kept();
  const refused = await send(w.stranger, method, path, body, headers);
  if (typeof stranger === "string") {
    expect(refused.body).toMatchObject({ code: stranger });
    expect(refused.status).toBeGreaterThanOrEqual(400);
  } else expect(refused).toMatchObject(stranger);
  expect(await kept()).toEqual(was);

  const real = await attacks[name]!(w.mine.seller);
  const reply = await send(w[real.by ?? "seller"], method, real.path, real.body, real.headers);
  if (real.owner) expect(reply.body).toMatchObject({ code: real.owner });
  else expect(reply.status, JSON.stringify(reply.body)).toBeLessThan(300);
});
