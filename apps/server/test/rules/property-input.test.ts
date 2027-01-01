import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  type Candidate,
  compareKeys,
  identityKeys,
  outline,
  type PropertyInput,
  propertyInput,
  questions,
  registrationKey,
  sqft,
} from "../../src/matching.ts";
import { switches } from "../../src/settings.ts";

const plot = {
  type: "plot",
  localityId: "00000000-0000-7000-8000-000000000001",
  typedAddress: "Near the water tank, Raipur",
  pinCode: "492007",
  longitude: 81.6,
  latitude: 21.2,
  locationFrom: "map",
  area: { value: 1000, unit: "sqft" },
  identity: { khasra: "1" },
};
const flat = { ...plot, type: "flat", identity: { building: "Maruti", unit: "301" } };
const home = { ...plot, type: "home", identity: { municipalNumber: "12" } };
/** What is wrong, as "field: code". Nothing when it can be listed. */
const faults = (input: object) =>
  propertyInput
    .safeParse(input)
    .error?.issues.map(
      (issue) => `${issue.path.join(".")}: ${(issue as { params?: { code: string } }).params?.code ?? issue.code}`,
    ) ?? [];
const square = (half: number, x = 81.6, y = 21.2) => [
  [x - half, y - half],
  [x + half, y - half],
  [x + half, y + half],
  [x - half, y + half],
];

describe("what can be listed", () => {
  test("one good example of each kind", () => {
    const project = { ...plot, type: "project", projectName: "Sagar Vihar", identity: { reraNumber: "PCGRERA1" } };
    const given = { building: "Maruti", unit: "1" };
    for (const input of [
      plot,
      { ...plot, type: "farmland" },
      flat,
      { ...flat, type: "commercial_unit" },
      home,
      project,
    ])
      expect(faults(input), input.type).toEqual([]);
    expect(faults({ ...home, type: "building" })).toEqual([]);
    expect(faults({ ...home, type: "pg", identity: { house: "4", ward: "3" } })).toEqual([]);
    expect(faults({ ...home, identity: { house: "4", street: "Main Road" } })).toEqual([]);
    expect(faults({ ...flat, projectId: plot.localityId, identity: given })).toEqual([]);
    expect(faults({ ...plot, identity: { ulpin: "12ab 34cd 56ef 78" } })).toEqual([]);
  });

  test("a house number alone names no house", () => {
    expect(faults({ ...home, identity: { house: "4" } })).toEqual(["identity.house: house_needed"]);
    expect(faults({ ...home, identity: { street: "Main Road", ward: "3" } })).toEqual(["identity.house: house_needed"]);
  });

  test("a project without its number says why", () => {
    const project = { ...plot, type: "project", projectName: "Sagar Vihar", identity: {} };
    expect(faults(project)).toEqual(["identity.reraNumber: rera_needed"]);
    expect(faults({ ...project, details: { noReraReason: "Eight flats on 400 square metres" } })).toEqual([]);
    expect(faults({ ...project, details: { noReraReason: "small" } })).toContain("details.noReraReason: too_small");
  });

  test("a part of a khasra is drawn", () => {
    const part = { ...plot, details: { partOfKhasra: true } };
    expect(faults(part)).toEqual(["boundary: boundary_part"]);
    expect(faults({ ...part, boundary: square(0.001) })).toEqual([]);
  });

  test("only a flat or a shop is in a project", () => {
    expect(faults({ ...home, projectId: plot.localityId })).toEqual(["projectId: wrong_choice"]);
    expect(faults({ ...plot, projectId: plot.localityId })).toEqual(["projectId: wrong_choice"]);
  });

  test("nobody may say who may live in a home, and in a PG only while the law of the state is clear", () => {
    const was = switches.pgForWhom;
    const pg = { ...home, type: "pg", details: { forWhom: "women" } };
    try {
      for (const on of [true, false]) {
        Object.assign(switches, { pgForWhom: on });
        expect(faults({ ...home, details: { forWhom: "women" } })).toContain("details.forWhom: wrong_choice");
        expect(faults(pg)).toEqual(on ? [] : ["details.forWhom: wrong_choice"]);
      }
    } finally {
      Object.assign(switches, { pgForWhom: was });
    }
  });

  test("the inner area is at most the whole", () => {
    const shop = (carpetSqft?: number, builtUpSqft?: number) =>
      faults({ ...flat, type: "commercial_unit", details: { carpetSqft, builtUpSqft } });
    expect(shop(500, 500)).toEqual([]);
    expect(shop(500, 499)).toEqual(["details.carpetSqft: too_large"]);
    expect(shop(500)).toEqual([]);
    expect(shop(undefined, 500)).toEqual([]);
  });

  test.each([
    "Flat 301, Maruti, Raipur",
    "flat no. 7, Maruti, Raipur",
    "Shop #4, Maruti, Raipur",
    "Door B-12, Maruti, Raipur",
    "office number 9, Maruti, Raipur",
    "Shop #12 Maruti, Raipur",
    "Maruti Office number B-4, Raipur",
    "Unit A101 Maruti, Raipur",
    "दुकान, Door No 5 Maruti, Raipur",
  ])("the private number of a flat stays out of the address: %s", (typedAddress) => {
    expect(faults({ ...flat, typedAddress })).toEqual(["typedAddress: unit_in_address"]);
  });

  test("a house has its number in its address, and a street number is no flat", () => {
    expect(faults({ ...home, typedAddress: "Flat 301, Maruti, Raipur" })).toEqual([]);
    expect(faults({ ...flat, typedAddress: "Maruti, 14 Canal Road, Raipur" })).toEqual([]);
  });
});

describe("a drawn boundary", () => {
  const drawn = (boundary: number[][]) => faults({ ...plot, boundary });

  test("has the pin in it, and sides that do not cross", () => {
    expect(drawn(square(0.001))).toEqual([]);
    expect(drawn(square(0.001, 81.61))).toEqual(["boundary: boundary_pin"]);
    const [a, b, c, d] = square(0.001) as [number[], number[], number[], number[]];
    expect(drawn([a, c, b, d])).toEqual(["boundary: boundary_crossed"]);
    expect(drawn([a, b, c, d, a])).toEqual(["boundary: boundary_repeated"]);
  });

  test("has 3 to 200 corners in India", () => {
    const round = (corners: number) =>
      Array.from({ length: corners }, (_, i) => {
        const turn = (2 * Math.PI * i) / corners;
        return [81.6 + 0.01 * Math.cos(turn), 21.2 + 0.01 * Math.sin(turn)];
      });
    expect(drawn(round(3))).toEqual([]);
    expect(drawn(round(200))).toEqual([]);
    expect(drawn(round(201))).toEqual(["boundary: too_big"]);
    expect(drawn(round(3).slice(0, 2))).toContain("boundary: too_small");
    expect(drawn(square(0.001, 60, 51)).some((fault) => fault.startsWith("boundary."))).toBe(true);
  });

  test("ends where it began", () => {
    const corners = square(1, 81, 21) as [number, number][];
    expect(outline(corners)).toEqual({ type: "Polygon", coordinates: [[...corners, corners[0]]] });
  });
});

/** The last value that is taken and the first one that is not. */
test.each<[string, (value: unknown) => object, unknown[], unknown[]]>([
  ["PIN code", (pinCode) => ({ pinCode }), ["100000", "999999"], ["092007", "49200", "4920070", "49200a", ""]],
  ["longitude", (longitude) => ({ longitude }), [68, 98], [67.999, 98.001, "81.6", Number.NaN]],
  ["latitude", (latitude) => ({ latitude }), [6, 38], [5.999, 38.001]],
  [
    "address",
    (typedAddress) => ({ typedAddress }),
    ["x".repeat(10), "x".repeat(300)],
    ["x".repeat(9), "x".repeat(301)],
  ],
  ["address of spaces", (typedAddress) => ({ typedAddress }), [], [" ".repeat(50)]],
  ["area", (value) => ({ area: { value, unit: "sqft" } }), [0.01, 1e9], [0, -1, 1e9 + 1, Number.POSITIVE_INFINITY]],
  ["unit of area", (unit) => ({ area: { value: 1, unit } }), ["sqft", "acre"], ["bigha", "", "toString"]],
  ["bedrooms", (bedrooms) => ({ bedrooms }), [0, 50], [-1, 51, 2.5]],
  ["colony", (areaName) => ({ areaName }), ["ab", "x".repeat(80)], ["a", "x".repeat(81)]],
  ["place of the pin", (locationFrom) => ({ locationFrom }), ["map", "device"], ["guess"]],
  ["road", (roadWidthFt) => ({ details: { roadWidthFt } }), [1, 500], [0, 501]],
  ["floor", (floor) => ({ details: { floor } }), [-5, 200], [-6, 201, 1.5]],
  ["bathrooms", (bathrooms) => ({ details: { bathrooms } }), [0, 50], [-1, 51]],
  ["year", (builtYear) => ({ details: { builtYear } }), [1800, 2100], [1799, 2101]],
  ["parking", (parking) => ({ details: { parking } }), [0, 1000], [-1, 1001]],
  ["day it is ready", (readyBy) => ({ details: { readyBy } }), ["2028-02-29"], ["2027-02-29", "soon"]],
  [
    "ULPIN",
    (ulpin) => ({ identity: { ulpin } }),
    ["12345678901234", "ab345678901234"],
    ["1234567890123", "123456789012345"],
  ],
  ["khasra", (khasra) => ({ identity: { khasra } }), ["1", "x".repeat(60)], [" ", "x".repeat(61)]],
])("%s has its limits", (_name, set, good, bad) => {
  for (const value of good) expect(faults({ ...plot, ...set(value) }), JSON.stringify(value)).toEqual([]);
  for (const value of bad) expect(faults({ ...plot, ...set(value) }), JSON.stringify(value)).not.toEqual([]);
});

test("what nobody asked for is refused and not stored", () => {
  expect(faults({ ...plot, status: "live" })).not.toEqual([]);
  expect(faults({ ...plot, details: { demonstration: true } })).not.toEqual([]);
  expect(faults({ ...plot, identity: { khasra: "1", owner: "Ravi" } })).not.toEqual([]);
});

test("every unit of area comes to the same square feet", () => {
  // 1 sq m = 10.7639 sq ft, 1 sq yd = 9, 1 acre = 43,560, 1 decimal = 435.6, 1 hectare = 107,639
  const size = (value: number, unit: PropertyInput["area"]["unit"]) => Math.round(sqft({ value, unit }));
  expect(size(1234, "sqft")).toBe(1234);
  expect(size(100, "sqm")).toBe(1076);
  expect(size(100, "sqyd")).toBe(900);
  expect(size(1, "acre")).toBe(43_560);
  expect(size(1, "decimal")).toBe(436);
  expect(size(1, "hectare")).toBe(107_639);
  // Hundredths are kept, and no more.
  expect(sqft({ value: 10.128, unit: "sqft" })).toBe(10.13);
});

describe("the keys of a place", () => {
  const village = { officialCode: "V1", stateCode: "CG" };
  const keys = (type: PropertyInput["type"], identity: object, details = {}) =>
    identityKeys({ type, identity, details } as PropertyInput, village).map(({ kind, key }) => [kind, key]);

  test("land is known by village, khasra and plot, and also by its ULPIN", () => {
    expect(keys("plot", { khasra: "48/1" })).toEqual([["khasra", "khasra|V1|48/1"]]);
    expect(keys("farmland", { khasra: "48/1", plot: "7" })).toEqual([["khasra", "khasra|V1|48/1|7"]]);
    expect(keys("plot", { ulpin: "12345678901234", khasra: "48/1" }).map(([kind]) => kind)).toEqual([
      "ulpin",
      "khasra",
    ]);
    // Two people can each offer a part of one khasra, so only a number of its own makes a part known.
    expect(keys("plot", { khasra: "48/1" }, { partOfKhasra: true })).toEqual([]);
    expect(keys("plot", { khasra: "48/1", plot: "7" }, { partOfKhasra: true })).toEqual([
      ["khasra", "khasra|V1|48/1|7"],
    ]);
  });

  test("a project is known in the whole state, a house only in its village", () => {
    expect(keys("project", { reraNumber: "pcg rera-12/3" })).toEqual([["rera_project", "rera_project|CG|PCGRERA123"]]);
    expect(keys("project", {})).toEqual([]);
    expect(keys("home", { municipalNumber: "12" })).toEqual([["municipal", "municipal|V1|number|12"]]);
  });

  test("a guest house and the building it is in are two pages", () => {
    const [[, house]] = keys("home", { municipalNumber: "12" }) as [[string, string]];
    const [[, guest]] = keys("pg", { municipalNumber: "12" }) as [[string, string]];
    expect(guest).toBe("municipal|V1|pg|number|12");
    expect(compareKeys(house, guest)).toBeNull();
    expect(compareKeys(guest, house)).toBeNull();
  });

  test("numbers of two kinds say nothing about each other", () => {
    expect(compareKeys("ulpin|12345678901234", "khasra|V1|48/1")).toBeNull();
    expect(compareKeys("ulpin|12345678901234", "ulpin|12345678901235")).toBe("different");
    expect(compareKeys("rera_project|CG|A1", "rera_project|CG|A2")).toBe("different");
  });

  test.each<[string, string, "same" | "different" | "unknown"]>([
    // The building, the tower, the floor, the unit.
    ["unit|V1|maruti|a|1|101", "unit|V1|maruti|b|1|101", "different"],
    ["unit|V1|maruti|a|1|101", "unit|V1|maruti||1|101", "unknown"],
    ["unit|V1|maruti|a|1|101", "unit|V1|marooti|a|2|101", "unknown"],
    ["unit|V1|maruti|a|1|aa1", "unit|V1|maruti|a|1|ab1", "different"],
    ["unit|V1|maruti|a|1|a1", "unit|V1|maruti|a|1|aa1", "unknown"],
    // The street, the ward, the house.
    ["municipal|V1|station|4|12", "municipal|V1|station|4|13", "different"],
    ["municipal|V1|station|4|12", "municipal|V1|station|5|12", "unknown"],
    ["municipal|V1|pg|station|4|12", "municipal|V1|pg|station|4|13", "different"],
    // The khasra, the plot.
    ["khasra|V1|48/1|7", "khasra|V1|48/1|8", "different"],
    ["khasra|V1|48/1|7", "khasra|V1|48/1", "unknown"],
  ])("%s and %s", (one, two, result) => {
    expect(compareKeys(one, two)).toBe(result);
  });

  test("who compares with whom makes no difference", async () => {
    const part = fc.constantFrom("", "1", "2", "a1", "1a");
    const key = fc.oneof(
      fc.tuple(part, part, part, part).map((parts) => ["unit", "V1", ...parts].join("|")),
      fc.tuple(part, part).map((parts) => ["khasra", "V1", ...parts].join("|")),
      fc.tuple(part, part, part).map((parts) => ["municipal", "V1", ...parts].join("|")),
      fc.tuple(part, part, part).map((parts) => ["municipal", "V1", "pg", ...parts].join("|")),
      part.map((one) => `municipal|V1|number|${one}`),
    );
    await fc.assert(
      fc.property(key, key, (one, two) => {
        expect(compareKeys(one, two)).toBe(compareKeys(two, one));
        expect(compareKeys(one, one)).toBe("same");
      }),
      { numRuns: 2000 },
    );
  });

  test("a registration number is its letters and digits", () => {
    expect(registrationKey(" pcg-rera/२०२४ 001 ")).toBe("PCGRERA2024001");
    expect(registrationKey("--")).toBe("");
  });
});

test("a question about the number of a hidden home goes to staff only, because it would tell that it is offered", () => {
  const candidate = (id: string, open: boolean, byNumber?: boolean) => ({ id, public: open, byNumber }) as Candidate;
  const asked = questions([
    candidate("open", true),
    candidate("open by number", true, true),
    candidate("hidden", false),
    candidate("hidden by number", false, true),
  ]);
  expect(asked.map(({ id }) => id)).toEqual(["open", "open by number", "hidden"]);
});
