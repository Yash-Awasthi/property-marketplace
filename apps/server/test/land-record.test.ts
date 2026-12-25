import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { landSupplier } from "../src/land-record-supplier.ts";
import { switches } from "../src/settings.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let reviewer: Client;
let buyer: Client;
let propertyId: string;

const record = (more: object = {}) => ({
  source: "State land records",
  certified: false,
  recordedOn: new Date().toISOString().slice(0, 10),
  khasra: "214/3",
  areaSqft: 1500,
  owners: ["Ramlal Sahu"],
  ...more,
});
const answers = (...records: object[]) =>
  landSupplier.use({ name: "stand-in", find: async () => ({ records, ownerName: "Ramlal Sahu" }) });

const askIt = () => reviewer.post(`/staff/properties/${propertyId}/land-record/ask`, { by: "khasra" });
const shown = async () => (await buyer.get(`/properties/${propertyId}/land-record`)).body;
const cases = async () => (await reviewer.get("/staff/queues/land-records")).body.items;

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  [reviewer] = await make.reviewers();
  buyer = await t.signIn("Buyer");
  ({ propertyId } = await make.live(await t.signIn("Seller"), { property: await make.plot("214/3") }));
}, 120_000);
afterAll(async () => {
  switches.landRecords = false;
  await make.stop();
  await t.stop();
});
beforeEach(() => {
  switches.landRecords = true;
  answers();
});

test("no record saves nothing", async () => {
  expect((await askIt()).body).toEqual({ outcome: "none" });
  expect((await shown()).record).toBeNull();
});

test("a record that agrees is shown with its source and date, without owners", async () => {
  answers(record());
  expect((await askIt()).body).toEqual({ outcome: "saved", records: 1, differences: {} });
  const body = await shown();
  expect(body.record).toMatchObject({ source: "State land records", record: { khasra: "214/3", areaSqft: "1500" } });
  expect(body.record.recordedOn).toBeTruthy();
  expect(body.record.fetchedAt).toBeTruthy();
  const stored = await t.owner.query("select * from land_record");
  expect(JSON.stringify([body, stored.rows])).not.toContain("Ramlal");
  expect(await cases()).toEqual([]);
});

test("a difference opens a case and leaves the listing alone", async () => {
  answers(record({ areaSqft: 1000 }));
  await askIt();
  const [open] = await cases();
  expect(open.differences).toEqual({ area: { record: 1000, listing: 1500 } });
  const { rows } = await t.owner.query("select area_sqft from property where id = $1", [propertyId]);
  expect(Number(rows[0].area_sqft)).toBe(1500);
  expect((await reviewer.post(`/staff/land-records/${open.id}`, { reason: "Seller to explain" })).status).toBe(200);
  expect(await cases()).toEqual([]);
});

test("two records make one case and both are shown", async () => {
  answers(record(), record({ areaSqft: 700 }));
  expect((await askIt()).body).toMatchObject({ records: 2, differences: { records: 2 } });
  expect((await shown()).records).toHaveLength(2);
  expect(await cases()).toHaveLength(1);
});

test("an old record goes to a reviewer, and a newer answer closes the case", async () => {
  answers(record({ recordedOn: "2019-04-01" }));
  await askIt();
  expect((await cases()).map((item: { differences: object }) => item.differences)).toEqual([{ old: "2019-04-01" }]);
  answers(record());
  await askIt();
  expect(await cases()).toEqual([]);
});

test("a supplier that is down changes nothing and its words are not logged", async () => {
  const before = (await shown()).record;
  landSupplier.use({
    name: "stand-in",
    find: async () => {
      throw new Error("Ramlal Sahu not reachable");
    },
  });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect((await askIt()).body).toEqual({ outcome: "down" });
  expect(warn.mock.calls).toEqual([["land record supplier: down"]]);
  warn.mockRestore();
  expect((await shown()).record).toEqual(before);
});

test("typed records work as before, and are all there is with the switch off", async () => {
  switches.landRecords = false;
  expect((await askIt()).body.code).toBe("SWITCHED_OFF");
  expect((await shown()).record).toBeNull();
  await reviewer.post(`/staff/properties/${propertyId}/land-record`, {
    source: "Bhuiyan, B-1",
    record: { Khasra: "214/3", "Owner name": "Ramlal Sahu", भूमिस्वामी: "रामलाल" },
  });
  expect((await shown()).record.record).toEqual({ Khasra: "214/3" });
});

test("production refuses the stand-in and unknown adapters", () => {
  expect(() => landSupplier.pick({ NODE_ENV: "production", LAND_RECORD_SUPPLIER: "stand-in" })).toThrow();
  expect(() => landSupplier.pick({ NODE_ENV: "test", LAND_RECORD_SUPPLIER: "other" })).toThrow();
  expect(landSupplier.pick({ NODE_ENV: "production" })).toBeNull();
});
