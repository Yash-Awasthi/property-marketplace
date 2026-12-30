/**
 * Makes the list of districts and tehsils for the map, and the lines of India and its states. Run it again when the
 * official list has changed: node tools/map-areas.mjs <folder with the sources> <folder of the map>. docs/operations/configuration.md names
 * the sources.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const [from, map] = process.argv.slice(2);
const read = (name) => readFileSync(join(from, name), "utf8").replace(/^\uFEFF/, "");
const table = (name) => {
  const [head, ...rows] = read(name)
    .trim()
    .split(/\r?\n/)
    .map((line) => [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((part) => part[1].replace(/^"|"$/g, "")));
  return rows.map((row) => Object.fromEntries(head.map((key, index) => [key, row[index]?.trim()])));
};
const DEVANAGARI = /^[\u0900-\u097F .()-]+$/;
const round = (value) => Math.round(value * 1e3) / 1e3;
const grow = (box, [lng, lat]) => {
  box[0] = Math.min(box[0], lng);
  box[1] = Math.min(box[1], lat);
  box[2] = Math.max(box[2], lng);
  box[3] = Math.max(box[3], lat);
  return box;
};
const none = () => [Infinity, Infinity, -Infinity, -Infinity];
const eachPoint = (part, run) => {
  if (typeof part[0] === "number") run(part);
  else for (const inner of part) eachPoint(inner, run);
};
const middleOf = ([west, south, east, north]) => [(west + east) / 2, (south + north) / 2];
const far = ([aLng, aLat], [bLng, bLat]) =>
  Math.hypot((aLng - bLng) * 111 * Math.cos((aLat * Math.PI) / 180), (aLat - bLat) * 111);
/** Names are spelled in many ways: Hasoud and Hasaud, Nawapara and Navapara. */
const keyOf = (name) =>
  name
    .toLowerCase()
    .replace(/\(.*?\)|\b(tehsil|tahsil|taluka?|sub ?-?division|hq|circle|block|mandal|town|city)\b/g, "")
    .replace(/[^a-z]/g, "")
    .replace(/ou|au/g, "o")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/w/g, "v")
    .replace(/([bcdgjkpst])h/g, "$1")
    .replace(/(.)\1/g, "$1")
    .replace(/a$/, "");

const thinner = (line, least) => {
  const keep = new Set([0, line.length - 1]);
  const stack = [[0, line.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [dx, dy] = [line[b][0] - line[a][0], line[b][1] - line[a][1]];
    const long = Math.hypot(dx, dy);
    let [most, place] = [least, 0];
    for (let index = a + 1; index < b; index++) {
      const [x, y] = [line[index][0] - line[a][0], line[index][1] - line[a][1]];
      const off = long ? Math.abs(x * dy - y * dx) / long : Math.hypot(x, y);
      if (off > most) [most, place] = [off, index];
    }
    if (place) {
      keep.add(place);
      stack.push([a, place], [place, b]);
    }
  }
  return line.filter((_, index) => keep.has(index));
};
const sizeOf = (ring) =>
  Math.abs(
    ring.reduce(
      (sum, [x, y], at) => sum + x * ring[(at + 1) % ring.length][1] - ring[(at + 1) % ring.length][0] * y,
      0,
    ),
  );
const isSimple = (ring) => {
  const side = ([ax, ay], [bx, by], [cx, cy]) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const at = (index) => ring[index % ring.length];
  for (let one = 0; one < ring.length; one++) {
    for (let two = one + 2; two < ring.length; two++) {
      if (one === 0 && two === ring.length - 1) continue;
      const [a, b, c, d] = [at(one), at(one + 1), at(two), at(two + 1)];
      if (side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0) return false;
    }
  }
  return true;
};
/** The outline with few enough corners for a search, and none where its lines would cross. */
const outline = (ring) => {
  for (let least = 0.0012; least < 0.05; least *= 1.35) {
    const half = Math.floor(ring.length / 2);
    const thin = [...thinner(ring.slice(0, half + 1), least), ...thinner(ring.slice(half), least).slice(1, -1)].map(
      (point) => point.map((value) => Math.round(value * 1e4) / 1e4),
    );
    if (thin.length < 4) return null;
    if (thin.length <= 60 && isSimple(thin)) return thin;
  }
  return null;
};

const outlines = JSON.parse(read("sub.geojson")).features.filter((one) => one.geometry);
const boxes = new Map();
const rings = new Map();
const districtBoxes = new Map();
const stateBoxes = new Map();
for (const { properties, geometry } of outlines) {
  const box = none();
  eachPoint(geometry.coordinates, (point) => grow(box, point));
  boxes.set(+properties.subdt_lgd, box);
  const parts = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const ring = outline(parts.map(([outer]) => outer).sort((a, b) => sizeOf(b) - sizeOf(a))[0]);
  if (ring) rings.set(+properties.subdt_lgd, ring);
  for (const [all, code] of [
    [districtBoxes, +(properties.dist_lgd_now ?? properties.dist_lgd)],
    [stateBoxes, +properties.state_lgd],
  ]) {
    const whole = all.get(code) ?? none();
    grow(whole, [box[0], box[1]]);
    all.set(code, grow(whole, [box[2], box[3]]));
  }
}

const RANK = { ADM3: 5, PPLA: 9, PPLA2: 8, PPLA3: 7, PPLA4: 6 };
const places = new Map();
for (const line of read("geonames/IN.txt").split("\n")) {
  const cell = line.split("\t");
  if (cell[6] !== "P" && cell[7] !== "ADM3" && cell[7] !== "ADM2") continue;
  const place = {
    at: [+cell[5], +cell[4]],
    rank: (RANK[cell[7]] ?? 0) * 1e6 + Number(cell[14] || 0),
    hi: cell[3].split(",").find((name) => DEVANAGARI.test(name)),
  };
  for (const key of new Set(
    [cell[1], cell[2], ...cell[3].split(",").filter((name) => /^[ -~]+$/.test(name))].map(keyOf),
  )) {
    if (key.length > 2) places.set(key, [...(places.get(key) ?? []), place]);
  }
}
const inside = ([lng, lat], [west, south, east, north], more) =>
  lng > west - more && lng < east + more && lat > south - more && lat < north + more;
const best = (name, box, more) =>
  (places.get(keyOf(name)) ?? [])
    .filter((place) => box && inside(place.at, box, more))
    .sort((a, b) => b.rank - a.rank)[0];

const local = new Map(
  table("local.csv").map((row) => [+row["Sub-District Code"], row["Sub-District Name(In Local)"] ?? ""]),
);
const states = new Map();
const found = { outline: 0, place: 0, district: 0, state: 0 };
const official = table("subdistricts.csv");
for (const row of official) {
  const code = +row["Sub-district Code"];
  const name = row["Sub-district Name"];
  const stateBox = stateBoxes.get(+row["State Code"]);
  const town = best(row["District Name"], stateBox, 0.1);
  const districtBox = districtBoxes.get(+row["District Code"]);
  const middle = districtBox ? middleOf(districtBox) : town?.at;
  let box = boxes.get(code);
  let place = best(name, box ?? districtBox, 0.08);
  if (box) found.outline++;
  else {
    // A district younger than the outlines has no box, and then its town is the measure.
    if (!place && middle)
      place = (places.get(keyOf(name)) ?? [])
        .filter((one) => far(one.at, middle) < 70)
        .sort((a, b) => far(a.at, middle) - far(b.at, middle))[0];
    if (!place && !middle) place = best(name, stateBox, 0);
    found[place ? "place" : middle ? "district" : "state"]++;
    const [lng, lat] = place?.at ?? middle ?? [];
    const half = place ? 0.11 : 0.25;
    box = lng === undefined ? stateBox : [lng - half, lat - half, lng + half, lat + half];
  }
  const state = states.get(row["State Name"]) ?? { name: row["State Name"], districts: new Map(), rings: {} };
  states.set(row["State Name"], state);
  const district = state.districts.get(row["District Name"]) ?? { name: row["District Name"], hi: town?.hi, areas: [] };
  state.districts.set(row["District Name"], district);
  const given = local.get(code);
  const hi = DEVANAGARI.test(given) ? given : place?.hi;
  district.areas.push({ name, ...(hi && { hi }), box: box.map(round) });
  const ring = rings.get(code);
  if (ring) {
    state.rings[district.name] ??= {};
    state.rings[district.name][name] = ring;
  }
}

const out = fileURLToPath(new URL("../public/map-areas/", import.meta.url));
mkdirSync(join(out, "outlines"), { recursive: true });
const byName = (a, b) => a.name.localeCompare(b.name);
/** The government list has the states in English only. */
const STATES_HI = {
  "Andaman And Nicobar Islands": "अंडमान और निकोबार द्वीपसमूह",
  "Andhra Pradesh": "आंध्र प्रदेश",
  "Arunachal Pradesh": "अरुणाचल प्रदेश",
  Assam: "असम",
  Bihar: "बिहार",
  Chandigarh: "चंडीगढ़",
  Chhattisgarh: "छत्तीसगढ़",
  Delhi: "दिल्ली",
  Goa: "गोवा",
  Gujarat: "गुजरात",
  Haryana: "हरियाणा",
  "Himachal Pradesh": "हिमाचल प्रदेश",
  "Jammu And Kashmir": "जम्मू और कश्मीर",
  Jharkhand: "झारखंड",
  Karnataka: "कर्नाटक",
  Kerala: "केरल",
  Ladakh: "लद्दाख",
  Lakshadweep: "लक्षद्वीप",
  "Madhya Pradesh": "मध्य प्रदेश",
  Maharashtra: "महाराष्ट्र",
  Manipur: "मणिपुर",
  Meghalaya: "मेघालय",
  Mizoram: "मिज़ोरम",
  Nagaland: "नागालैंड",
  Odisha: "ओडिशा",
  Puducherry: "पुदुच्चेरी",
  Punjab: "पंजाब",
  Rajasthan: "राजस्थान",
  Sikkim: "सिक्किम",
  "Tamil Nadu": "तमिलनाडु",
  Telangana: "तेलंगाना",
  "The Dadra And Nagar Haveli And Daman And Diu": "दादरा और नगर हवेली और दमन और दीव",
  Tripura: "त्रिपुरा",
  "Uttar Pradesh": "उत्तर प्रदेश",
  Uttarakhand: "उत्तराखंड",
  "West Bengal": "पश्चिम बंगाल",
};
const index = [];
for (const state of [...states.values()].sort(byName)) {
  const file = state.name.toLowerCase().replace(/[^a-z]+/g, "-");
  const whole = none();
  const districts = [...state.districts.values()].sort(byName);
  for (const district of districts) {
    district.areas.sort(byName);
    for (const { box } of district.areas) {
      grow(whole, [box[0], box[1]]);
      grow(whole, [box[2], box[3]]);
    }
  }
  writeFileSync(join(out, `${file}.json`), JSON.stringify(districts));
  writeFileSync(join(out, "outlines", `${file}.json`), JSON.stringify(state.rings));
  index.push({ file, name: state.name, hi: STATES_HI[state.name], box: whole.map(round) });
}
writeFileSync(join(out, "index.json"), JSON.stringify(index));
console.log(`${official.length} tehsils in ${index.length} states: ${JSON.stringify(found)}`);

// A piece of an outline that two states share is a line between them. One that belongs to a single state is India's.
const TOUCHES_ABROAD = new Set([1, 2, 3, 5, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 24, 37]);
const lines = JSON.parse(read("states.geojson")).features;
const at = ([lng, lat]) => `${lng.toFixed(4)},${lat.toFixed(4)}`;
const pieces = new Map();
for (const { properties, geometry } of lines) {
  const rings = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  for (const ring of rings.flat()) {
    for (let index = 1; index < ring.length; index++) {
      const ends = [at(ring[index - 1]), at(ring[index])];
      if (ends[0] === ends[1]) continue;
      const key = [...ends].sort().join(" ");
      const piece = pieces.get(key) ?? { ends, times: 0, state: +properties.State_LGD };
      piece.times++;
      pieces.set(key, piece);
    }
  }
}
/** Pieces in a row become one line, with points closer than `least` degrees to the straight way left out. */
const joined = (list, least) => {
  const next = new Map();
  for (const piece of list) for (const end of piece.ends) next.set(end, [...(next.get(end) ?? []), piece]);
  const used = new Set();
  const all = [];
  for (const start of list) {
    if (used.has(start)) continue;
    used.add(start);
    const line = [...start.ends];
    for (const side of ["push", "unshift"]) {
      for (;;) {
        const end = side === "push" ? line.at(-1) : line[0];
        const more = next.get(end).find((piece) => !used.has(piece));
        if (!more) break;
        used.add(more);
        line[side](more.ends[0] === end ? more.ends[1] : more.ends[0]);
      }
    }
    all.push(
      thinner(
        line.map((point) => point.split(",").map(Number)),
        least,
      ),
    );
  }
  return all.filter((line) => line.length > 1);
};
const all = [...pieces.values()];
const coast = ({ ends, state }) => {
  const [lng, lat] = ends[0].split(",").map(Number);
  return (state === 24 && (lat < 23.55 || (lng > 69 && lat < 23.9))) || (state === 19 && lat < 21.75);
};
// One file for each square of three degrees, so that a map loads only the lines near its view.
const squares = new Map();
const add = (kind, list, least) => {
  const drawn = joined(list, least);
  for (const line of drawn) {
    let [part, last] = [[line[0]], ""];
    const close = () => {
      if (part.length < 2) return;
      const square = squares.get(last) ?? [];
      square.push({ type: "Feature", properties: { kind }, geometry: { type: "LineString", coordinates: part } });
      squares.set(last, square);
    };
    for (let index = 1; index < line.length; index++) {
      const now = line[index - 1].map((value) => Math.floor(value / 3)).join("_");
      if (last && now !== last) {
        close();
        part = [line[index - 1]];
      }
      last = now;
      part.push(line[index]);
    }
    close();
  }
  return drawn.length;
};
const india = all.filter((piece) => piece.times === 1 && TOUCHES_ABROAD.has(piece.state) && !coast(piece));
const count = [
  add("india", india, 0.0004),
  add(
    "state",
    all.filter((piece) => piece.times > 1),
    0.0008,
  ),
];
mkdirSync(join(map, "lines"), { recursive: true });
for (const [name, features] of squares) {
  writeFileSync(join(map, "lines", `${name}.json`), JSON.stringify({ type: "FeatureCollection", features }));
}
console.log(`Lines: ${count[0]} of India, ${count[1]} of states, in ${squares.size} squares`);
