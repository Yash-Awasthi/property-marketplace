/** Outlines of areas: painted on a grid, so that shapes with small gaps and overlaps between them still join. */

/** The side of a cell in degrees, about 200 metres. */
const STEP = 0.002;

export const eachPoint = (part, run) => {
  if (typeof part[0] === "number") run(part);
  else for (const inner of part) eachPoint(inner, run);
};

export function gridOf([west, south, east, north]) {
  const across = Math.ceil((east - west) / STEP) + 2;
  const up = Math.ceil((north - south) / STEP) + 2;
  return { west: west - STEP, south: south - STEP, across, up, size: across * up };
}

/** Paints the cells whose middle lies in a shape. The first ring is the outside, the others are holes. */
export function fill({ west, south, across, up }, cells, rings, value) {
  let [low, high] = [Infinity, -Infinity];
  for (const [, lat] of rings[0]) {
    low = Math.min(low, lat);
    high = Math.max(high, lat);
  }
  const first = Math.max(0, Math.ceil((low - south) / STEP - 0.5));
  const last = Math.min(up - 1, Math.floor((high - south) / STEP - 0.5));
  for (let row = first; row <= last; row++) {
    const lat = south + (row + 0.5) * STEP;
    const cuts = [];
    for (const ring of rings) {
      for (let at = 1; at < ring.length; at++) {
        const [ax, ay] = ring[at - 1];
        const [bx, by] = ring[at];
        if (ay > lat !== by > lat) cuts.push(ax + ((lat - ay) * (bx - ax)) / (by - ay));
      }
    }
    cuts.sort((a, b) => a - b);
    for (let at = 1; at < cuts.length; at += 2) {
      const start = Math.max(0, Math.ceil((cuts[at - 1] - west) / STEP - 0.5));
      const end = Math.min(across - 1, Math.floor((cuts[at] - west) / STEP - 0.5));
      if (start <= end) cells.fill(value, row * across + start, row * across + end + 1);
    }
  }
}

/** A tehsil with less of an older one than this only has a village drawn a little over its edge. */
const TRACE = 0.02;

/**
 * Gives ground without a village, as towns and forests are, to the nearest tehsil within the same older tehsil.
 * Returns how many cells each tehsil got in this way where another could have had them. In an older tehsil that was
 * never divided there is no other, and in `wild` ground, such as a forest, nobody looks for a home.
 */
export function spread({ across, size }, was, now, wild, kinds) {
  const got = new Uint32Array(kinds);
  const queue = new Uint32Array(size);
  const painted = new Map();
  for (let cell = 0; cell < size; cell++) {
    if (!now[cell] || !was[cell]) continue;
    const heirs = painted.get(was[cell]) ?? new Map();
    heirs.set(now[cell], (heirs.get(now[cell]) ?? 0) + 1);
    painted.set(was[cell], heirs);
  }
  const heirsOf = new Map();
  for (const [older, heirs] of painted) {
    const all = [...heirs.values()].reduce((sum, count) => sum + count, 0);
    heirsOf.set(older, new Set([...heirs].filter(([, count]) => count / all > TRACE).map(([kind]) => kind)));
  }
  let end = 0;
  for (let cell = 0; cell < size; cell++) if (heirsOf.get(was[cell])?.has(now[cell])) queue[end++] = cell;
  for (let at = 0; at < end; at++) {
    const cell = queue[at];
    // The grid has an empty edge all around, so a neighbour is never in another row.
    for (const next of [cell - 1, cell + 1, cell - across, cell + across]) {
      if (next < 0 || next >= size || now[next] || was[next] !== was[cell]) continue;
      now[next] = now[cell];
      if (!wild[next] && heirsOf.get(was[cell]).size > 1) got[now[cell]]++;
      queue[end++] = next;
    }
  }
  return got;
}

/** How many cells each value has, and the box around them. */
export function cellsOf({ across, size }, cells, kinds, as) {
  const all = Array.from({ length: kinds }, () => ({
    count: 0,
    left: Infinity,
    right: -1,
    bottom: Infinity,
    top: -1,
  }));
  for (let cell = 0; cell < size; cell++) {
    const value = as ? as[cells[cell]] : cells[cell];
    if (!value) continue;
    const one = all[value];
    const [column, row] = [cell % across, Math.floor(cell / across)];
    one.count++;
    one.left = Math.min(one.left, column);
    one.right = Math.max(one.right, column);
    one.bottom = Math.min(one.bottom, row);
    one.top = Math.max(one.top, row);
  }
  return all;
}

/** The line around the largest piece, or null if that is less than `share` of the area. */
export function outerRing({ west, south, across }, cells, holds, { count, left, right, bottom, top }, share) {
  if (!count) return null;
  const [wide, high] = [right - left + 1, top - bottom + 1];
  const piece = new Int32Array(wide * high);
  const stack = [];
  let [best, most, pieces] = [0, 0, 0];
  for (let start = 0; start < piece.length; start++) {
    const isOurs = (at) => holds(cells[(Math.floor(at / wide) + bottom) * across + (at % wide) + left]);
    if (piece[start] || !isOurs(start)) continue;
    piece[start] = ++pieces;
    stack.push(start);
    let found = 0;
    while (stack.length) {
      const at = stack.pop();
      found++;
      const column = at % wide;
      for (const next of [column ? at - 1 : -1, column < wide - 1 ? at + 1 : -1, at - wide, at + wide]) {
        if (next < 0 || next >= piece.length) continue;
        if (piece[next] || !isOurs(next)) continue;
        piece[next] = pieces;
        stack.push(next);
      }
    }
    if (found > most) [best, most] = [pieces, found];
  }
  if (most / count < share) return null;

  const inside = (x, y) => x >= 0 && y >= 0 && x < wide && y < high && piece[y * wide + x] === best;
  const begin = piece.indexOf(best);
  const origin = [begin % wide, Math.floor(begin / wide)];
  // Walks with the area on the left: east, north, west, south.
  const ways = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  const ahead = [
    [0, 0, 0, -1],
    [-1, 0, 0, 0],
    [-1, -1, -1, 0],
    [0, -1, -1, -1],
  ];
  const ring = [];
  let [x, y] = origin;
  let way = 0;
  do {
    x += ways[way][0];
    y += ways[way][1];
    const [leftX, leftY, rightX, rightY] = ahead[way];
    const turn = !inside(x + leftX, y + leftY) ? 1 : inside(x + rightX, y + rightY) ? 3 : 0;
    if (turn) ring.push([west + (x + left) * STEP, south + (y + bottom) * STEP]);
    way = (way + turn) % 4;
  } while (x !== origin[0] || y !== origin[1] || way !== 0);
  // Closed, as the rings of a map file are.
  return [ring.at(-1), ...ring];
}

export const thinner = (line, least) => {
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

export const sizeOf = (ring) =>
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
export const outline = (ring, most = 60) => {
  for (let least = 0.0012; least < 0.05; least *= 1.35) {
    const half = Math.floor(ring.length / 2);
    const thin = [...thinner(ring.slice(0, half + 1), least), ...thinner(ring.slice(half), least).slice(1, -1)].map(
      (point) => point.map((value) => Math.round(value * 1e4) / 1e4),
    );
    if (thin.length < 4) return null;
    if (thin.length <= most && isSimple(thin)) return thin;
  }
  return null;
};
