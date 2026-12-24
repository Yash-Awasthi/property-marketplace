import { expect, test } from "vitest";
import { compareKeys, identityKeys, type PropertyInput, propertyInput } from "../src/matching.ts";
import { namesUnit } from "../src/names.ts";

const place = { officialCode: "V1", stateCode: "CG" };
type Identity = Partial<PropertyInput["identity"]>;
const keyOf = (type: PropertyInput["type"], identity: Identity, details = {}) =>
  identityKeys({ type, identity, details } as PropertyInput, place)[0]?.key;

/** The comparison table of docs/03-requirements.md, with what a missing part means. */
test.each<[string, PropertyInput["type"], Identity, Identity, ReturnType<typeof compareKeys>]>([
  ["the same khasra, written two ways", "plot", { khasra: "48 / 1" }, { khasra: "४८/१" }, "same"],
  ["another khasra", "plot", { khasra: "48/1" }, { khasra: "48/2" }, "different"],
  ["the same khasra and plot", "plot", { khasra: "48/1", plot: "7" }, { khasra: "48-1", plot: "07" }, "same"],
  ["two plots of one khasra", "plot", { khasra: "48/1", plot: "7" }, { khasra: "48/1", plot: "8" }, "different"],
  ["one side has no plot number", "plot", { khasra: "48/1", plot: "7" }, { khasra: "48/1" }, "unknown"],
  [
    "the same flat",
    "flat",
    { building: "Maruti Residency", tower: "Tower A", floor: "3rd floor", unit: "301" },
    { building: "maruti", tower: "A", floor: "3", unit: "301" },
    "same",
  ],
  [
    "the same flat without its tower",
    "flat",
    { building: "Maruti", tower: "A", floor: "3", unit: "301" },
    { building: "Maruti", floor: "3", unit: "301" },
    "unknown",
  ],
  [
    "the same number in another tower",
    "flat",
    { building: "Maruti", tower: "A", unit: "301" },
    { building: "Maruti", tower: "B", unit: "301" },
    "different",
  ],
  [
    "another flat",
    "flat",
    { building: "Maruti", tower: "A", unit: "301" },
    { building: "Maruti", unit: "302" },
    "different",
  ],
  ["the same municipal number", "home", { municipalNumber: "12/4" }, { municipalNumber: "12 / 4" }, "same"],
  ["another municipal number", "home", { municipalNumber: "12/4" }, { municipalNumber: "12/5" }, "different"],
  ["house number and municipal number", "home", { municipalNumber: "12" }, { house: "12", ward: "3" }, null],
  ["the same project", "project", { reraNumber: "PCGRERA 12-3" }, { reraNumber: "pcgrera123" }, "same"],
])("%s", (_name, type, one, two, result) => {
  expect(compareKeys(keyOf(type, one)!, keyOf(type, two)!)).toBe(result);
  expect(compareKeys(keyOf(type, two)!, keyOf(type, one)!)).toBe(result);
});

test("a part of a khasra without a number of its own has no key", () => {
  expect(keyOf("plot", { khasra: "48/1" }, { partOfKhasra: true })).toBeUndefined();
});

test.each([
  ["301, ABC Tower, Shankar Nagar", "301", true],
  ["A-301 ABC Tower, Shankar Nagar", "301", true],
  ["ABC Tower, ३०१, Shankar Nagar", "301", true],
  ["ABC Tower, Shankar Nagar", "301", false],
  ["Maruti Residency, Lane 4, Shankar Nagar", "4", false],
  ["Maruti Residency, Sector 27", "27", false],
  ["Maruti Residency, Raipur 492007", "7", false],
])("%s gives away %s: %s", (address, unit, found) => {
  expect(namesUnit(address, unit)).toBe(found);
});

test("every fault in the facts has a code of its own", () => {
  const read = (more: object) => {
    const result = propertyInput.safeParse({
      type: "plot",
      localityId: "00000000-0000-7000-8000-000000000001",
      typedAddress: "Near the water tank, Raipur",
      pinCode: "492007",
      longitude: 81.6,
      latitude: 21.2,
      locationFrom: "map",
      area: { value: 1000, unit: "sqft" },
      identity: {},
      ...more,
    });
    return result.error?.issues.map((issue) => (issue as { params?: { code: string } }).params?.code) ?? [];
  };
  expect(read({})).toEqual(["khasra_needed"]);
  expect(read({ identity: { khasra: "1" }, pinCode: "12" })).toEqual(["pin_code"]);
  expect(read({ identity: { ulpin: "12" } })).toEqual(["ulpin"]);
  expect(read({ type: "project", identity: {} })).toEqual(["project_name_needed", "rera_needed"]);
  expect(read({ type: "home", identity: {} })).toEqual(["house_needed"]);
  expect(read({ type: "flat", identity: {} })).toEqual(["building_needed", "unit_needed"]);
  const flat = { type: "flat", identity: { building: "ABC", unit: "301" }, typedAddress: "301, ABC Tower, Raipur" };
  expect(read(flat)).toEqual(["unit_in_address"]);
  const corners = [
    [81.599, 21.199],
    [81.601, 21.199],
    [81.601, 21.201],
  ];
  expect(read({ identity: { khasra: "1" }, boundary: [...corners, corners[0]] })).toEqual(["boundary_repeated"]);
});
