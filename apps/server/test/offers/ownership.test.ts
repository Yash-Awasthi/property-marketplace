import { afterAll, beforeAll, expect, test } from "vitest";
import { settings } from "../../src/settings.ts";
import { type Client, startTest, type Test } from "../help.ts";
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

const CLEAR = { allAgree: "yes", ownerDied: "no", loan: "no", courtCase: "no" };
const sql = async (text: string, values: unknown[] = []) => (await t.owner.query(text, values)).rows;
const checkOf = async (offerId: string, kind: string) =>
  (await sql("select result::text, reason from offer_check where offer_id = $1 and kind = $2", [offerId, kind]))[0];
const dayOf = async (offerId: string) =>
  (await sql("select ownership_at as at from offer where id = $1", [offerId]))[0].at?.getTime();

test("a sale needs the four answers, and a rent or a project refuses them", async () => {
  const seller = await t.signIn("Answers");
  const send = async (intent: string, terms: object, property?: object, sellerRole = "owner") =>
    seller.post("/offers", {
      publicPlace: "1",
      intent,
      sellerRole,
      property: property ?? (await make.home()),
      terms,
    });
  const without = await send("sale", { ...make.SALE, ownership: undefined });
  expect((await seller.post(`/offers/${without.body.id}/submit`)).body.missing).toContain("ownership");
  expect((await send("sale", { ownership: { ...CLEAR, loan: undefined } })).status).toBe(400);

  const rent = await send("rent", { ...make.RENT, ownership: CLEAR });
  expect(rent).toMatchObject({ status: 400, body: { problems: { "terms.ownership": { code: "wrong_choice" } } } });
  const project = {
    ...(await make.home()),
    type: "project",
    projectName: "Asked Court",
    bedrooms: undefined,
    identity: { reraNumber: "PCGRERA-ASKED-1" },
  };
  expect((await send("sale", { ownership: CLEAR }, project, "builder")).body.problems).toHaveProperty([
    "terms.ownership",
  ]);

  const draft = await send("sale", { ownership: CLEAR });
  expect(await dayOf(draft.body.id)).toBeTruthy();
  const cleared = await seller.patch(
    `/offers/${draft.body.id}`,
    { ownership: null },
    await make.version(draft.body.id),
  );
  expect(cleared.status).toBe(200);
  expect(await dayOf(draft.body.id)).toBeUndefined();
});

test("answers that can end a sale wait for a reviewer, and a loan is only shown", async () => {
  const seller = await t.signIn("Honest seller");
  const { offerId, propertyId, status } = await make.live(seller);
  expect(status).toBe("live");
  const shown = async () => (await t.client().get(`/properties/${propertyId}`)).body.sellers[0];
  expect(await shown()).toMatchObject({ ownership: CLEAR, ownershipAt: expect.any(String) });
  const say = async (change: object) =>
    seller.patch(`/offers/${offerId}`, { ownership: { ...CLEAR, ...change } }, await make.version(offerId));

  const first = await dayOf(offerId);
  expect((await say({})).status).toBe(200);
  expect(await dayOf(offerId)).toBe(first);

  expect((await say({ loan: "yes" })).status).toBe(200);
  expect(await make.statusOf(offerId)).toBe("live");
  expect(await dayOf(offerId)).toBeGreaterThan(first);
  expect((await shown()).ownership.loan).toBe("yes");

  for (const change of [{ courtCase: "yes" }, { ownerDied: "unknown" }, { allAgree: "no" }]) {
    expect((await say(change)).status).toBe(200);
    expect(await checkOf(offerId, "ownership")).toEqual({ result: "pending", reason: "ownership_answers" });
    expect(await make.statusOf(offerId)).toBe("checking");
    const [reviewer] = await make.reviewers();
    const { items } = (await reviewer.get("/staff/queues/offers")).body;
    const row = items.find((item: { ownership?: object }) => item.ownership && JSON.stringify(item).includes(offerId));
    expect(row.ownership).toEqual({ ...CLEAR, ...change });
    expect((await make.decideCheck(offerId, "ownership")).body.status).toBe("live");
    // The same answers need no second look, whatever the loan.
    expect((await say({ ...change, loan: "yes" })).status).toBe(200);
    expect(await make.statusOf(offerId)).toBe("live");
  }
});

test("a listing that was public before the question stays public", async () => {
  const { offerId } = await make.live(await t.signIn("Earlier seller"));
  await sql("update offer set ownership = null, ownership_at = null where id = $1", [offerId]);
  expect(await make.evaluate(offerId)).toBe("live");
  expect(await checkOf(offerId, "ownership")).toEqual({ result: "passed", reason: "public_before" });
});

const [NORTH, EAST] = [0.00155, 0.00155];
const CORNERS = [
  [NORTH, EAST],
  [NORTH, -EAST],
  [-NORTH, EAST],
  [-NORTH, -EAST],
] as const;
interface Near {
  khasra: string;
  seller: Client;
  at: readonly [number, number];
  sqft?: number;
  days?: number;
  status?: string;
}

test("small plots side by side wait for a look at a layout without RERA", { timeout: 60_000 }, async () => {
  const [colony, other] = [await t.signIn("Colony"), await t.signIn("Neighbour")];
  const centre = await make.spot("Kachna");
  const identity = { khasra: "48/1", plot: "1" };
  const { offerId, propertyId } = await make.live(colony, {
    property: await make.plot("48/1", { ...centre, identity }),
  });
  expect(await checkOf(offerId, "rera")).toMatchObject({ reason: "not_needed" });

  const add = async (near: Near) => {
    const [made] = await sql(
      `insert into property (type, state_code, locality_id, typed_address, pin_code, latitude, longitude, location_from, area_sqft,
         details, created_at)
       values ('plot', 'CG', $1, 'Beside it, Kachna, Raipur', '492001', $2, $3, 'map', $4, $5, now() - make_interval(days => $6)) returning id`,
      [
        centre.localityId,
        centre.latitude + near.at[0],
        centre.longitude + near.at[1],
        near.sqft ?? 1500,
        { identity: { khasra: near.khasra } },
        near.days ?? 0,
      ],
    );
    await sql(
      `insert into offer (property_id, seller_id, seller_role, intent, status, price_paise)
       values ($1, $2, 'owner', 'sale', $3, 100000000)`,
      [made.id, near.seller.id, near.status ?? "checking"],
    );
    return made.id as string;
  };
  /** Four plots at the corners, with one of them changed. What the plot in the middle then waits for. */
  const beside = async (each: (index: number) => Pick<Near, "khasra" | "seller">, last: Partial<Near> = {}) => {
    const made: string[] = [];
    for (const [index, at] of CORNERS.entries()) made.push(await add({ ...each(index), at, ...(index === 3 && last) }));
    await make.evaluate(offerId);
    const { reason } = await checkOf(offerId, "rera");
    await sql("update offer set status = 'removed' where property_id = any($1)", [made]);
    return reason;
  };
  const parts = (index: number) => ({ khasra: `48/${index + 2}`, seller: other });
  const whole = (seller: Client) => (index: number) => ({ khasra: String(900 + index), seller });

  const many = "many_small_plots";
  expect(await beside(parts), "one parent number").toBe(many);
  expect(await beside(whole(colony)), "one seller").toBe(many);
  expect(await beside(whole(other)), "strangers").toBe("not_needed");
  expect(await beside(parts, { at: [0.0036, 0] }), "one is 400 metres away").toBe("not_needed");
  expect(await beside(parts, { sqft: 6000 }), "one is large").toBe("not_needed");
  expect(await beside(parts, { status: "draft" }), "one is a draft").toBe("not_needed");
  expect(await beside(parts, { days: settings.smallPlots.days + 5 }), "one is from long ago").toBe("not_needed");

  await sql("update property set created_at = created_at - interval '2 years' where id = $1", [propertyId]);
  expect(await beside(parts), "the plot itself counts at any age").toBe(many);

  for (const [index, at] of CORNERS.entries()) await add({ ...parts(index), at });
  expect(await make.evaluate(offerId)).toBe("checking");
  expect((await make.decideCheck(offerId, "rera")).body.status).toBe("live");
  await add({ khasra: "48/9", seller: other, at: [0, 0.0017] });
  expect(await make.evaluate(offerId), "the yes stays when the next plot comes").toBe("live");
});
