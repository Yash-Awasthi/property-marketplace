/**
 * Brings the outlines of tehsils up to date and adds those of districts and states. The outlines that are published are
 * older than the official list, but the list says which villages a tehsil has now, and villages have shapes. Run it
 * after map-areas.mjs, with the shapes of the villages coming in:
 *
 *   7z x -so LGD_Villages.geojsonl.7z | node tools/area-outlines.mjs <folder with the sources>
 *
 * docs/operations/configuration.md names the sources.
 */
import { createReadStream, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { cellsOf, eachPoint, fill, gridOf, outerRing, outline, sizeOf, spread } from "./outlines.mjs";

const from = process.argv[2];
const areas = fileURLToPath(new URL("../public/map-areas/", import.meta.url));
const json = (file) => JSON.parse(readFileSync(join(areas, file), "utf8"));
const linesOf = (input) => createInterface({ input, crlfDelay: Infinity });
async function* table(name) {
  let head;
  for await (const line of linesOf(createReadStream(join(from, name)))) {
    if (!line) continue;
    const cells = [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((part) => part[1].replace(/^"|"$/g, ""));
    if (head) yield Object.fromEntries(head.map((key, index) => [key, cells[index]?.trim()]));
    else head = cells.map((cell) => cell.replace(/^\uFEFF/, ""));
  }
}
const partsOf = ({ type, coordinates }) => (type === "Polygon" ? [coordinates] : coordinates);

/** The official list as it is now. The place in it is the number that a tehsil has on a grid. */
const tehsils = [null];
const byCode = new Map();
for await (const row of table("subdistricts.csv")) {
  const code = +row["Sub-district Code"];
  byCode.set(code, tehsils.length);
  tehsils.push({
    code,
    name: row["Sub-district Name"],
    district: row["District Name"],
    state: +row["State Code"],
    stateName: row["State Name"],
    listed: 0,
    drawn: 0,
  });
}
const homeOf = new Map();
const byCensus = new Map();
/** A town has no village, but mostly the name of its tehsil: Akaltara (M). */
const townOf = (state, name) => `${state} ${name.toLowerCase().replace(/\(.*|[^a-z]/g, "")}`;
const byName = new Map();
for (const [index, one] of tehsils.entries()) {
  if (!one) continue;
  const name = townOf(one.state, one.name);
  byName.set(name, byName.has(name) ? 0 : index);
}
for await (const row of table("villages.csv")) {
  const index = byCode.get(+row["Sub-District Code"]);
  if (!index) continue;
  const code = +row["Village Code"];
  homeOf.set(code, index);
  if (+row["Census 2011 Code"]) byCensus.set(+row["Census 2011 Code"], code);
  tehsils[index].listed++;
}

// The older outlines: each state gets a grid, and each of its cells the tehsil that it had.
const old = [null];
const grids = new Map();
const olds = [];
for await (const line of linesOf(createReadStream(join(from, "tehsils.geojsonl")))) {
  if (!line) continue;
  const { properties, geometry } = JSON.parse(line);
  if (geometry) olds.push({ code: +properties.subdt_lgd, state: +properties.state_lgd, parts: partsOf(geometry) });
}
for (const state of new Set(olds.map((one) => one.state))) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const one of olds) {
    if (one.state !== state) continue;
    eachPoint(one.parts, ([lng, lat]) => {
      box[0] = Math.min(box[0], lng);
      box[1] = Math.min(box[1], lat);
      box[2] = Math.max(box[2], lng);
      box[3] = Math.max(box[3], lat);
    });
  }
  const grid = gridOf(box);
  grids.set(state, {
    grid,
    was: new Uint16Array(grid.size),
    now: new Uint16Array(grid.size),
    wild: new Uint8Array(grid.size),
  });
}
for (const { code, state, parts } of olds) {
  const { grid, was } = grids.get(state);
  for (const rings of parts) fill(grid, was, rings, old.length);
  old.push(code);
}
olds.length = 0;

const drawn = new Set();
for await (const line of linesOf(process.stdin)) {
  if (!line) continue;
  const { properties, geometry } = JSON.parse(line);
  const code = homeOf.has(+properties.vil_lgd) ? +properties.vil_lgd : byCensus.get(+properties.vilcode11);
  const state = +properties.state_lgd;
  const index = homeOf.get(code) ?? byName.get(townOf(state, properties.vilname11 ?? ""));
  const own = grids.get(index ? tehsils[index].state : state);
  if (!own || !geometry) continue;
  if (!index) {
    // Forests, rivers and the like have a shape, but no number and no name in the census.
    if (!code && !properties.vilname11) for (const rings of partsOf(geometry)) fill(own.grid, own.wild, rings, 1);
    continue;
  }
  if (code && !drawn.has(code)) {
    tehsils[index].drawn++;
    drawn.add(code);
  }
  for (const rings of partsOf(geometry)) fill(own.grid, own.now, rings, index);
}

/** With fewer of its villages than this, or more ground that could be of another tehsil, a new outline is a guess. */
const VILLAGES = 0.4;
const GUESSED = 0.4;
/** The largest piece must be this much of the whole, because one line cannot go around several. */
const WHOLE = 0.8;
/** Two outlines that agree this well are the same tehsil, and the one that is published is finer. */
const SAME = 0.92;
const found = { kept: 0, renewed: 0, added: 0, none: 0, districts: 0, states: 0 };

const stateRings = new Map();
for (const line of readFileSync(join(from, "states.geojsonl"), "utf8").trim().split("\n")) {
  const { properties, geometry } = JSON.parse(line);
  const outers = partsOf(geometry)
    .map(([outer]) => outer.map(([lng, lat]) => [lng, lat]))
    .sort((a, b) => sizeOf(b) - sizeOf(a));
  // One line cannot go around islands.
  const whole = outers.reduce((sum, ring) => sum + sizeOf(ring), 0);
  if (sizeOf(outers[0]) / whole > 0.95) stateRings.set(+properties.State_LGD, outline(outers[0], 300));
}

for (const entry of json("index.json")) {
  const list = json(`${entry.file}.json`);
  const rings = json(`outlines/${entry.file}.json`);
  const own = tehsils.flatMap((one, at) => (one?.stateName === entry.name ? [at] : []));
  const state = tehsils[own[0]]?.state;
  const at = grids.get(state);
  if (!at) continue;
  const { grid, was, now, wild } = at;
  const guessed = spread(grid, was, now, wild, tehsils.length);
  // A tehsil that is all town has no villages. It keeps its ground.
  for (let cell = 0; cell < grid.size; cell++) {
    if (!now[cell] && was[cell]) now[cell] = byCode.get(old[was[cell]]) ?? 0;
  }
  const cells = cellsOf(grid, now, tehsils.length);
  const before = cellsOf(grid, was, old.length);
  const districtOf = new Uint16Array(tehsils.length);
  const districts = [...new Set(own.map((one) => tehsils[one].district))];
  for (const one of own) districtOf[one] = districts.indexOf(tehsils[one].district) + 1;
  /** Districts with a tehsil that is younger than the published outlines. */
  const divided = new Set(own.filter((one) => !old.includes(tehsils[one].code)).map((one) => tehsils[one].district));

  for (const one of own) {
    const { code, name, district, listed, drawn } = tehsils[one];
    const place = list.find((item) => item.name === district)?.areas.find((item) => item.name === name);
    const mine = cells[one];
    if (!place) continue;
    const last = old.indexOf(code);
    let both = 0;
    for (let row = mine.bottom; last > 0 && row <= mine.top; row++) {
      for (let cell = row * grid.across + mine.left; cell <= row * grid.across + mine.right; cell++) {
        if (now[cell] === one && was[cell] === last) both++;
      }
    }
    const had = last > 0 && rings[district]?.[name];
    if (had && (!listed || !drawn || both / (mine.count + before[last].count - both) > SAME)) {
      found.kept++;
      continue;
    }
    const sure = drawn / listed >= VILLAGES && guessed[one] / mine.count <= GUESSED;
    const ring = sure ? outerRing(grid, now, (value) => value === one, mine, WHOLE) : null;
    const thin = ring && outline(ring, 60);
    if (thin) {
      rings[district] ??= {};
      rings[district][name] = thin;
      const side = (axis, pick) => Math.round(pick(...thin.map((spot) => spot[axis])) * 1e3) / 1e3;
      // The page says that such an outline is joined from villages.
      place.joined = true;
      place.box = [side(0, Math.min), side(1, Math.min), side(0, Math.max), side(1, Math.max)];
      found[had ? "renewed" : "added"]++;
    } else if (had && !divided.has(district)) {
      found.kept++;
    } else {
      // An old outline that may hold a younger tehsil too is worse than none.
      if (had) delete rings[district][name];
      found.none++;
    }
  }
  const wide = cellsOf(grid, now, districts.length + 1, districtOf);
  for (const [order, name] of districts.entries()) {
    if (!list.some((item) => item.name === name) || !wide[order + 1].count) continue;
    const ring = outerRing(grid, now, (value) => districtOf[value] === order + 1, wide[order + 1], WHOLE);
    const thin = ring && outline(ring, 60);
    if (!thin) continue;
    rings[name] ??= {};
    // No tehsil has an empty name, so this is the district itself.
    rings[name][""] = thin;
    found.districts++;
  }
  // And no district has one, so this is the state.
  const whole = stateRings.get(state);
  if (whole) {
    rings[""] = { "": whole };
    found.states++;
  }
  grids.delete(state);
  writeFileSync(join(areas, `${entry.file}.json`), JSON.stringify(list));
  writeFileSync(join(areas, "outlines", `${entry.file}.json`), JSON.stringify(rings));
}
console.log(`${drawn.size} villages: ${JSON.stringify(found)}`);
