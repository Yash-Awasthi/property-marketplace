import { afterAll, beforeAll, expect, test } from "vitest";
import { buildSearch } from "../src/clock.ts";
import { evaluateOffer } from "../src/publishing.ts";
import { buildSearchRows } from "../src/search-row.ts";
import { writeViews } from "../src/views.ts";
import { type Client, startTest, type Test } from "./help.ts";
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

const checkedSeller = async () => {
  const seller = await t.signIn("Seller");
  await make.verify(seller);
  return seller;
};

const ROUTES = ["", "/sellers", "/history", "/distances"];

const answers = async (who: Client, id: string) => {
  const replies = await Promise.all([...ROUTES, "/land-record"].map((route) => who.get(`/properties/${id}${route}`)));
  return replies.map((reply) => reply.status);
};

const locality = async (propertyId: string) =>
  (
    await t.owner.query(
      "select l.latitude, l.longitude from property p join locality l on l.id = p.locality_id where p.id = $1",
      [propertyId],
    )
  ).rows[0] as { latitude: number; longitude: number };

test("search engines get public properties only, and never the demonstration ones", async () => {
  const seller = await checkedSeller();
  const { propertyId, offerId } = await make.live(seller);
  const listed = async () => {
    const { groups } = (await t.client().get("/sitemap")).body;
    const parts = groups.filter((name: string) => name.startsWith("properties-"));
    const replies = await Promise.all(parts.map((name: string) => t.client().get(`/sitemap/${name}`)));
    return replies.flatMap((reply) => reply.body.items.map((item: { id: string }) => item.id));
  };
  await buildSearch(make.worker, 60_000);
  expect(await listed()).toContain(propertyId);
  await t.owner.query(`update property set details = details || '{"demonstration": true}' where id = $1`, [propertyId]);
  expect(await listed()).not.toContain(propertyId);
  await t.owner.query("update property set details = details - 'demonstration' where id = $1", [propertyId]);
  await seller.post(`/offers/${offerId}/close`, { reason: "sold" });
  await buildSearch(make.worker, 60_000);
  expect(await listed()).not.toContain(propertyId);
});

test("a paper that has ended is not shown as checked", async () => {
  const seller = await checkedSeller();
  const { propertyId, offerId } = await make.live(seller);
  await t.owner.query(
    `insert into authority (offer_id, kind, granted_by, result, checked_at, expires_at)
     values ($1, 'title', $2, 'passed', now() - interval '2 days', now() - interval '1 day')`,
    [offerId, seller.id],
  );
  expect((await t.client().get(`/properties/${propertyId}`)).body.sellers[0].authority).toHaveLength(1);
  expect((await seller.get(`/offers/${offerId}/preview`)).body.sellers[0].authority).toHaveLength(1);
});

test("a property that was never approved is not found on any route", async () => {
  const seller = await t.signIn("Drafting seller");
  const made = await seller.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
  });
  expect(await answers(seller, made.body.propertyId)).toEqual([404, 404, 404, 404, 404]);
  expect((await t.client().get(`/properties?ids=${made.body.propertyId}`)).body.items).toEqual([]);
});

test("without an approved offer the page has no address, pin, photos or description, and later is gone", async () => {
  const { propertyId, seller } = await make.removedOffer();
  expect(await answers(seller, propertyId)).toEqual([200, 200, 200, 200, 200]);
  const page = (await t.client().get(`/properties/${propertyId}`)).body;
  expect(page).toMatchObject({
    page: "closed",
    available: false,
    exactPlace: false,
    typedAddress: "",
    pinCode: "",
    boundaryGeojson: null,
    identity: {},
    details: {},
    sellers: [],
    media: [],
    ...(await locality(propertyId)),
  });
  expect((await t.client().get(`/properties/${propertyId}/sellers`)).body.items).toEqual([]);
  expect((await t.client().get(`/properties/${propertyId}/distances`)).body.items).toEqual([]);
  expect((await t.client().get(`/properties?ids=${propertyId}`)).body.items).toEqual([]);

  await t.owner.query("update property set public_until = now() - interval '1 minute' where id = $1", [propertyId]);
  expect(await answers(seller, propertyId)).toEqual([404, 404, 404, 404, 404]);
});

test("a merged property only says where it went", async () => {
  const gone = await make.live(await checkedSeller());
  const kept = await make.live(await checkedSeller());
  await t.owner.query("update property set status = 'merged', merged_into = $2 where id = $1", [
    gone.propertyId,
    kept.propertyId,
  ]);
  const viewer = await t.signIn("Reader of a merged page");
  expect((await viewer.get(`/properties/${gone.propertyId}`)).body).toEqual({ movedTo: kept.propertyId });
  expect(await answers(viewer, gone.propertyId)).toEqual([200, 404, 404, 404, 404]);
});

test("a frozen property stays public", async () => {
  const { propertyId } = await make.frozenProperty();
  const viewer = await t.signIn("Reader of a frozen page");
  expect(await answers(viewer, propertyId)).toEqual([200, 200, 200, 200, 200]);
  expect((await viewer.get(`/properties/${propertyId}`)).body).toMatchObject({ page: "public", frozen: true });
});

test("the exact pin is shown only with the seller's yes", async () => {
  const no = await make.live(await checkedSeller(), { publicPlace: false });
  const hidden = (await t.client().get(`/properties/${no.propertyId}`)).body;
  expect(hidden).toMatchObject({ page: "public", exactPlace: false, boundaryGeojson: null });
  expect(hidden).toMatchObject(await locality(no.propertyId));
  const measured = await t.client().get(`/properties/${no.propertyId}/distances?latitude=21.3&longitude=81.6`);
  expect(measured.body).toMatchObject({ items: [], chosen: null });

  const yes = await make.live(await checkedSeller());
  const { rows } = await t.owner.query("select latitude, longitude from property where id = $1", [yes.propertyId]);
  const shown = (await t.client().get(`/properties/${yes.propertyId}`)).body;
  expect(shown).toMatchObject({ exactPlace: true, ...rows[0] });
  expect(shown.identity).not.toHaveProperty("house");
  expect(shown.identity).not.toHaveProperty("unit");
});

test("badges beside an offer belong to its role and property, and name no staff member", async () => {
  const seller = await checkedSeller();
  await make.verify(seller, "rera_agent");
  await make.verify(seller, "rera_project", "TEST-0002");
  const { propertyId, offerId } = await make.live(seller);
  await make.passLand(offerId);
  const [offer] = (await t.client().get(`/properties/${propertyId}`)).body.sellers;
  expect(offer.checks.map((check: { kind: string }) => check.kind)).toEqual(["identity"]);
  expect(offer.checks[0]).not.toHaveProperty("reference");
  expect(offer.siteVisit.staff).toBe("");
});

test("a visitor counts once a day, and neither robots nor the seller count", async () => {
  const seller = await checkedSeller();
  const { propertyId, offerId } = await make.live(seller);
  const views = async () => {
    await writeViews(t.db);
    const { rows } = await t.owner.query(
      "select coalesce(sum(views), 0)::int as n from offer_day where offer_id = $1",
      [offerId],
    );
    return rows[0].n as number;
  };
  const before = await views();
  const visitor = t.client();
  await visitor.get(`/properties/${propertyId}`);
  await visitor.get(`/properties/${propertyId}`);
  await t.client().get(`/properties/${propertyId}`, { "user-agent": "Googlebot/2.1" });
  await seller.get(`/properties/${propertyId}`);
  expect(await views()).toBe(before + 1);
  await visitor.get(`/properties/${propertyId}`);
  expect(await views()).toBe(before + 1);
  await t.client().get(`/properties/${propertyId}`);
  // A write that fails keeps the view for the next one.
  await t.owner.query("alter table offer_view rename to offer_view_away");
  await expect(writeViews(t.db)).rejects.toThrow();
  await t.owner.query("alter table offer_view_away rename to offer_view");
  expect(await views()).toBe(before + 2);
});

test("each account counts once for good on a property, and lists can be sorted by it", async () => {
  const seller = await checkedSeller();
  const [quiet, seen] = [await make.live(seller), await make.live(seller)];
  const opened = async (who: Pick<Client, "get">, id: string) => (await who.get(`/properties/${id}/mine`)).body.views;
  const one = await t.signIn("Looks around");
  const other = await t.signIn("Looks as well");
  expect(await opened(one, seen.propertyId)).toBe(1);
  // Before and after it is saved, and as often as they like.
  for (let at = 0; at < 3; at++) expect(await opened(one, seen.propertyId)).toBe(1);
  await writeViews(t.db);
  for (let at = 0; at < 3; at++) expect(await opened(one, seen.propertyId)).toBe(1);
  expect((await one.get(`/properties/${seen.propertyId}`)).body.views).toBe(1);
  expect(await opened(other, seen.propertyId)).toBe(2);
  // Neither the seller nor somebody who is not signed in counts.
  expect(await opened(seller, seen.propertyId)).toBe(1);
  expect(await opened(t.client(), seen.propertyId)).toBeUndefined();
  await writeViews(t.db);
  await writeViews(t.db);
  expect((await t.client().get(`/properties/${seen.propertyId}`)).body.views).toBe(2);
  expect((await t.client().get(`/properties/${quiet.propertyId}`)).body.views).toBe(0);

  const list = async (more = "") =>
    (await t.client().get(`/search?sort=views&limit=50${more}`)).body.items as { id: string; views: number }[];
  const items = await list();
  expect(items[0]).toMatchObject({ id: seen.propertyId, views: 2 });
  expect(items.map((item) => item.views)).toEqual(items.map((item) => item.views).sort((a, b) => b - a));
  // The next build of the row keeps the number, and the marks name nobody.
  await make.worker.transaction().execute((trx) => buildSearchRows(trx, [seen.propertyId]));
  expect((await list("&minPrice=1&seller=owner"))[0]).toMatchObject({ id: seen.propertyId, views: 2 });
  const { rows } = await t.owner.query("select viewer from property_viewer where property_id = $1", [seen.propertyId]);
  expect(rows.map((row) => row.viewer.length)).toEqual([32, 32]);
});

test("a view that could not be saved is saved with the next ones", async () => {
  const { propertyId } = await make.live(await checkedSeller());
  await (await t.signIn("Comes while it fails")).get(`/properties/${propertyId}/mine`);
  await t.owner.query("alter table property_viewer rename to property_viewer_away");
  await expect(writeViews(t.db)).rejects.toThrow();
  await t.owner.query("alter table property_viewer_away rename to property_viewer");
  await writeViews(t.db);
  expect((await t.client().get(`/properties/${propertyId}`)).body.views).toBe(1);
});

test("a page that the leaving of a seller closed counts its days afresh with a new public offer", async () => {
  const { offerId, propertyId } = await make.live(await t.signIn("Comes after"));
  await t.owner.query("update property set public_until = now() where id = $1", [propertyId]);
  await t.owner.query("update offer set status = 'checking' where id = $1", [offerId]);
  expect(await t.db.transaction().execute((trx) => evaluateOffer(trx, offerId))).toBe("live");
  const { rows } = await t.owner.query("select public_until from property where id = $1", [propertyId]);
  expect(rows).toEqual([{ public_until: null }]);
});
