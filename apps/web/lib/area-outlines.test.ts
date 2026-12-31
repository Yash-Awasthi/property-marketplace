import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { cellsOf, fill, gridOf, outerRing, spread, outline as thinned } from "../tools/outlines.mjs";
import { isSimple, MOST_CORNERS } from "./ring";

type Ring = [number, number][];
const outline = (ring: Ring) => thinned(ring) as Ring;
const square = (west: number, south: number, east: number, north: number): Ring => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
];
const edges = (ring: Ring) => [
  Math.min(...ring.map(([x]) => x)),
  Math.min(...ring.map(([, y]) => y)),
  Math.max(...ring.map(([x]) => x)),
  Math.max(...ring.map(([, y]) => y)),
];
const near = (found: number[], wanted: number[]) => {
  for (const [at, value] of wanted.entries()) expect(Math.abs(found[at]! - value)).toBeLessThan(0.004);
};
const start = () => {
  const grid = gridOf([80, 20, 80.4, 20.2]);
  return { grid, was: new Uint16Array(grid.size), now: new Uint16Array(grid.size), wild: new Uint8Array(grid.size) };
};
const ringOf = ({ grid, now }: ReturnType<typeof start>, kind: number) =>
  outerRing(grid, now, (value: number) => value === kind, cellsOf(grid, now, 4)[kind]!, 0.8) as Ring | null;

test("villages with a gap between them join into one tehsil, and the ground between two goes to the nearest", () => {
  const all = start();
  fill(all.grid, all.was, [square(80, 20, 80.4, 20.2)], 1);
  fill(all.grid, all.now, [square(80, 20, 80.1, 20.2)], 1);
  fill(all.grid, all.now, [square(80.104, 20, 80.16, 20.2)], 1);
  fill(all.grid, all.now, [square(80.24, 20, 80.4, 20.2)], 2);
  const guessed = spread(all.grid, all.was, all.now, all.wild, 4);
  near(edges(outline(ringOf(all, 1)!)), [80, 20, 80.2, 20.2]);
  near(edges(outline(ringOf(all, 2)!)), [80.2, 20, 80.4, 20.2]);
  expect(guessed[1]).toBeGreaterThan(0);
  expect(guessed[2]).toBeGreaterThan(0);
});

test("ground is not a guess in a forest, nor where the older tehsil was never divided", () => {
  const forest = start();
  fill(forest.grid, forest.was, [square(80, 20, 80.4, 20.2)], 1);
  fill(forest.grid, forest.now, [square(80, 20, 80.1, 20.2)], 1);
  fill(forest.grid, forest.now, [square(80.3, 20, 80.4, 20.2)], 2);
  forest.wild.fill(1);
  expect([...spread(forest.grid, forest.was, forest.now, forest.wild, 4)]).toEqual([0, 0, 0, 0]);

  const whole = start();
  fill(whole.grid, whole.was, [square(80, 20, 80.4, 20.2)], 1);
  fill(whole.grid, whole.now, [square(80, 20, 80.1, 20.2)], 1);
  expect([...spread(whole.grid, whole.was, whole.now, whole.wild, 4)]).toEqual([0, 0, 0, 0]);
  near(edges(ringOf(whole, 1)!), [80, 20, 80.4, 20.2]);
});

test("nothing spreads over the edge of an older tehsil", () => {
  const all = start();
  fill(all.grid, all.was, [square(80, 20, 80.2, 20.2)], 1);
  fill(all.grid, all.was, [square(80.2, 20, 80.4, 20.2)], 2);
  fill(all.grid, all.now, [square(80, 20, 80.1, 20.2)], 1);
  spread(all.grid, all.was, all.now, all.wild, 4);
  near(edges(ringOf(all, 1)!), [80, 20, 80.2, 20.2]);
});

test("an area in two pieces has no outline, and a hole or a corner that touches does not break one", () => {
  const apart = start();
  fill(apart.grid, apart.now, [square(80, 20, 80.1, 20.2)], 1);
  fill(apart.grid, apart.now, [square(80.2, 20, 80.3, 20.2)], 1);
  expect(ringOf(apart, 1)).toBeNull();
  expect(ringOf(apart, 3)).toBeNull();

  const holed = start();
  fill(holed.grid, holed.now, [square(80, 20, 80.2, 20.2), square(80.05, 20.05, 80.1, 20.1)], 1);
  fill(holed.grid, holed.now, [square(80.2, 20.196, 80.21, 20.2)], 1);
  near(edges(ringOf(holed, 1)!), [80, 20, 80.21, 20.2]);
  expect(isSimple(outline(ringOf(holed, 1)!))).toBe(true);
});

const read = (file: string) =>
  JSON.parse(readFileSync(new URL(`../public/map-areas/${file}.json`, import.meta.url), "utf8"));
type Listed = { name: string; areas: { name: string; joined?: boolean; box: number[] }[] };

test("every outline can be searched in, belongs to a listed area, and fills the box that the map moves to", () => {
  const wrong: string[] = [];
  for (const { file } of read("index") as { file: string }[]) {
    const list = read(file) as Listed[];
    const rings = read(`outlines/${file}`) as Record<string, Record<string, Ring>>;
    for (const [district, inside] of Object.entries(rings)) {
      const areas = list.find(({ name }) => name === district)?.areas;
      if (district && !areas) wrong.push(`${file}: ${district}`);
      for (const [name, ring] of Object.entries(inside)) {
        const area = areas?.find((one) => one.name === name);
        const where = `${file}: ${district}/${name}`;
        if (name && !area) wrong.push(where);
        // A state is never searched by its outline: it is far too large.
        if (district && (ring.length > MOST_CORNERS || !isSimple(ring))) wrong.push(`${where} corners`);
        if (area?.joined && edges(ring).some((side, at) => Math.abs(side - area.box[at]!) > 0.002))
          wrong.push(`${where} box`);
      }
    }
  }
  expect(wrong).toEqual([]);
});

test("Chhattisgarh and its districts all have an edge, and nearly all of its tehsils", () => {
  const list = read("chhattisgarh") as Listed[];
  const rings = read("outlines/chhattisgarh") as Record<string, Record<string, Ring>>;
  expect(rings[""]?.[""]).toBeDefined();
  expect(list.filter(({ name }) => !rings[name]?.[""])).toEqual([]);
  const without = list.flatMap(({ name, areas }) => areas.filter((area) => !rings[name]?.[area.name]));
  expect(without.length).toBeLessThan(15);
  for (const name of ["Raipur", "Arang", "Dharsiwa", "Kharora", "Mandir Hasoud", "Gobra Nawapara"])
    expect(rings.Raipur?.[name], name).toBeDefined();
});
