import * as fc from "fast-check";
import { expect, test } from "vitest";
import {
  areaSqft,
  contains,
  degreesFor,
  isSimple,
  metresBetween,
  type Point,
  polygonText,
  repeatsCorner,
  SQFT,
} from "../../src/geo.ts";

/** One degree of latitude on a ball of 6,371,008.8 metres. */
const DEGREE = 111_195.08;
const RAIPUR: Point = [81.63, 21.25];
/** So many metres east and north of Raipur. */
const at = (east: number, north: number): Point => [
  RAIPUR[0] + east / (DEGREE * Math.cos((RAIPUR[1] * Math.PI) / 180)),
  RAIPUR[1] + north / DEGREE,
];
const shape = (...corners: [number, number][]) => corners.map(([east, north]) => at(east, north));

test("distances on the ground", () => {
  expect(metresBetween([81, 21], [81, 22])).toBeCloseTo(DEGREE, 0);
  expect(metresBetween([81, 0], [82, 0])).toBeCloseTo(DEGREE, 0);
  // A degree of longitude is half as long at 60 degrees.
  expect(metresBetween([10, 60], [11, 60])).toBeCloseTo(55_597, 0);
  expect(metresBetween(RAIPUR, at(30, 40))).toBeCloseTo(50, 2);
  expect(metresBetween(RAIPUR, RAIPUR)).toBe(0);
});

test("a distance is the same both ways, and no way round is shorter", async () => {
  const spot = fc.tuple(fc.double({ min: 68, max: 98, noNaN: true }), fc.double({ min: 6, max: 38, noNaN: true }));
  await fc.assert(
    fc.property(spot, spot, spot, (a, b, c) => {
      const straight = metresBetween(a as Point, b as Point);
      expect(straight).toBeCloseTo(metresBetween(b as Point, a as Point), 5);
      const round = metresBetween(a as Point, c as Point) + metresBetween(c as Point, b as Point);
      expect(straight).toBeLessThanOrEqual(round + 1e-6);
    }),
  );
});

test("the size of a plot, whichever way and from whichever corner it was drawn", () => {
  const plot = shape([0, 0], [10, 0], [10, 20], [0, 20]);
  const size = 200 * 10.7639104;
  for (const ring of [plot, [...plot].reverse(), [...plot.slice(2), ...plot.slice(0, 2)]]) {
    expect(areaSqft(ring)).toBeCloseTo(size, 0);
  }
  // Half of it, and a shape like an L.
  expect(areaSqft(shape([0, 0], [10, 0], [0, 20]))).toBeCloseTo(size / 2, 0);
  expect(areaSqft(shape([0, 0], [10, 0], [10, 10], [5, 10], [5, 20], [0, 20]))).toBeCloseTo(size * 0.75, 0);
});

test("the units in which land is sold", () => {
  expect(SQFT).toMatchObject({ sqft: 1, sqyd: 9, acre: 43_560, decimal: 435.6 });
  expect(SQFT.sqm).toBeCloseTo(10.7639, 4);
  expect(SQFT.hectare / SQFT.sqm).toBeCloseTo(10_000, 6);
});

test("a point inside, outside and in the bay of a shape", () => {
  const bay = shape([0, 0], [30, 0], [30, 30], [20, 30], [20, 10], [10, 10], [10, 30], [0, 30]);
  for (const [east, north, inside] of [
    [5, 20, true],
    [25, 20, true],
    [15, 5, true],
    [15, 20, false],
    [15, 31, false],
    [-1, 5, false],
    [31, 5, false],
    [15, -1, false],
  ] as const) {
    expect(contains(bay, at(east, north)), `${east}, ${north}`).toBe(inside);
    expect(contains([...bay].reverse(), at(east, north)), `${east}, ${north} the other way`).toBe(inside);
  }
});

/** Corners around a middle in the order of their directions, so no two sides cross. */
const around = fc
  .uniqueArray(fc.integer({ min: 0, max: 35 }), { minLength: 5, maxLength: 12 })
  .chain((turns) =>
    fc
      .array(fc.integer({ min: 20, max: 60 }), { minLength: turns.length, maxLength: turns.length })
      .map((far) =>
        turns
          .sort((a, b) => a - b)
          .map((turn, index): [number, number] => [
            far[index]! * Math.cos((turn * Math.PI) / 18),
            far[index]! * Math.sin((turn * Math.PI) / 18),
          ]),
      ),
  )
  // The middle must lie inside: no gap of half a turn between two corners.
  .filter((corners) =>
    corners.every(([x, y], index) => {
      const [nextX, nextY] = corners[(index + 1) % corners.length]!;
      return x * nextY - nextX * y > 1;
    }),
  );

test("a shape drawn around its middle never crosses itself, holds the middle, and nothing outside its box", async () => {
  await fc.assert(
    fc.property(around, (corners) => {
      const ring = shape(...corners);
      expect(isSimple(ring)).toBe(true);
      expect(contains(ring, RAIPUR)).toBe(true);
      expect(contains(ring, at(61, 0))).toBe(false);
      expect(contains(ring, at(0, -61))).toBe(false);
      expect(areaSqft(ring)).toBeGreaterThan(0);
    }),
  );
});

test("two corners of a round shape in the wrong order make it cross itself", async () => {
  const round = (count: number) =>
    Array.from({ length: count }, (_, index): [number, number] => [
      50 * Math.cos((2 * Math.PI * index) / count),
      50 * Math.sin((2 * Math.PI * index) / count),
    ]);
  await fc.assert(
    fc.property(fc.integer({ min: 4, max: 14 }), fc.nat(), (count, start) => {
      const corners = round(count);
      const one = start % count;
      const next = (one + 1) % count;
      [corners[one], corners[next]] = [corners[next]!, corners[one]!];
      expect(isSimple(shape(...corners))).toBe(false);
    }),
  );
});

test("corners a centimetre apart are one, and those farther apart are two", () => {
  const [lng, lat] = RAIPUR;
  const far: Point = [lng + 0.001, lat + 0.001];
  expect(repeatsCorner([RAIPUR, far, [lng + 0.9e-7, lat - 0.9e-7]])).toBe(true);
  expect(repeatsCorner([RAIPUR, far, [lng + 1.2e-7, lat]])).toBe(false);
  expect(repeatsCorner([RAIPUR, far, [lng, lat + 1.2e-7]])).toBe(false);
});

test("the text of a shape for the database, whole and drawn in towards its middle", () => {
  const ring: Point[] = [
    [0, 0],
    [4, 0],
    [4, 8],
    [0, 8],
  ];
  expect(polygonText(ring)).toBe("((0,0),(4,0),(4,8),(0,8))");
  expect(polygonText(ring, 0.5)).toBe("((1,2),(3,2),(3,6),(1,6))");
});

test("a reach in degrees covers its metres in every direction", async () => {
  expect(degreesFor(111_320, 0)).toBe(1);
  expect(degreesFor(111_320, 60)).toBeCloseTo(2, 6);
  // Near a pole it stops growing.
  expect(degreesFor(111_320, 89)).toBe(5);
  await fc.assert(
    fc.property(fc.integer({ min: 1, max: 5000 }), fc.double({ min: 6, max: 38, noNaN: true }), (metres, lat) => {
      const reach = degreesFor(metres, lat);
      expect(metresBetween([80, lat], [80 + reach, lat])).toBeGreaterThan(metres * 0.998);
      expect(metresBetween([80, lat], [80, lat + reach])).toBeGreaterThan(metres * 0.998);
    }),
  );
});
