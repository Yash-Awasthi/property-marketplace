/**
 * Generates and draws the land in the page header: farm plots on the left that
 * become a town on the right. The same seed always gives the same land.
 * It is an illustration and never uses real property data.
 */

import { isBlack } from "./theme";

export type Point = readonly [number, number];
export type PlotKind = "field" | "pond" | "plot" | "house" | "building";

export interface Plot {
  shape: Point[];
  centre: Point;
  depth: number;
  /** 0 is farmland, 1 is town. */
  town: number;
  kind: PlotKind;
  squareFeet: number;
  fill: string;
  footprint: Point[];
  height: number;
  paint: number;
  hasTank: boolean;
  furrows: Point[][];
}

export interface View {
  width: number;
  height: number;
  scale: number;
  originX: number;
  originY: number;
}

const TURN = (24 * Math.PI) / 180;
const COS = Math.cos(TURN);
const SIN = Math.sin(TURN);
const TILT = 0.5;
const REACH = 1150;

/** A plaster model on a desk: one family of warm stone, and colour only on the plot that is chosen. */
const FIELDS = ["#ead9d2", "#e6d2cb", "#eee0d9", "#e2cdc7", "#f1e5df", "#e8d5cc", "#ecdcd3", "#dfc9c3"];
const EMPTY_PLOTS = ["#f5ebe6", "#f2e5df", "#f7efeb"];
const GROUND = "#efe1db";
const ROAD = "#d3bdb8";
const POND = "#c3c4cf";

/** Lit wall, shaded wall, roof. */
const PAINTS = [
  ["#fffaf7", "#d9c1bb", "#fffdfb"],
  ["#fdf4ef", "#d2b8b2", "#fff9f5"],
  ["#fbf0ea", "#cdb1ab", "#fef6f1"],
  ["#fff7f1", "#dcc6bf", "#fffcf9"],
  ["#f9ede7", "#c9aca7", "#fdf3ee"],
  ["#fdf6f3", "#d5bcb7", "#fffbf9"],
] as const;
const CHOSEN = ["#a32550", "#6b1130", "#c23c69"] as const;

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rotate = ([x, y]: Point): Point => [x * COS - y * SIN, x * SIN + y * COS];
const unrotate = ([x, y]: Point): Point => [x * COS + y * SIN, -x * SIN + y * COS];

export function area(shape: Point[]): number {
  let sum = 0;
  shape.forEach(([x, y], i) => {
    const [nx, ny] = shape[(i + 1) % shape.length]!;
    sum += x * ny - nx * y;
  });
  return Math.abs(sum) / 2;
}

function middle(shape: Point[]): Point {
  let x = 0;
  let y = 0;
  for (const p of shape) {
    x += p[0];
    y += p[1];
  }
  return [x / shape.length, y / shape.length];
}

/** Keeps the part of a shape on one side of a line, at least `gap` away from it. */
function cut(shape: Point[], on: Point, normal: Point, gap: number): Point[] {
  const distance = (p: Point) => (p[0] - on[0]) * normal[0] + (p[1] - on[1]) * normal[1] - gap;
  const kept: Point[] = [];
  shape.forEach((a, i) => {
    const b = shape[(i + 1) % shape.length]!;
    const da = distance(a);
    const db = distance(b);
    if (da >= 0) kept.push(a);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      kept.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  });
  return kept;
}

const shrink = (shape: Point[], centre: Point, by: number): Point[] =>
  shape.map(([x, y]) => [centre[0] + (x - centre[0]) * by, centre[1] + (y - centre[1]) * by]);

const smooth = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

export function contains(shape: Point[], [x, y]: Point): boolean {
  let sign = 0;
  for (let i = 0; i < shape.length; i++) {
    const [ax, ay] = shape[i]!;
    const [bx, by] = shape[(i + 1) % shape.length]!;
    const side = Math.sign((bx - ax) * (y - ay) - (by - ay) * (x - ax));
    if (side && sign && side !== sign) return false;
    if (side) sign = side;
  }
  return true;
}

export function makeLand(seed = 492001): Plot[] {
  const next = random(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
  const plots: Plot[] = [];

  function finish(shape: Point[]) {
    const centre = middle(shape);
    const [rx, depth] = rotate(centre);
    if (Math.abs(rx) > REACH || Math.abs(depth) > 900) return;
    const town = smooth(-260, 420, rx + (next() - 0.5) * 220);
    const size = area(shape);
    const roll = next();

    let kind: PlotKind = "field";
    if (town > 0.3) kind = roll < 0.13 ? "plot" : town > 0.72 && roll > 0.55 ? "building" : "house";
    else if (town > 0.08 && roll < 0.22) kind = "house";
    else if (size > 11000 && roll > 0.93) kind = "pond";

    const furrows: Point[][] = [];
    const fill =
      kind === "pond" ? POND : kind === "field" ? pick(FIELDS) : kind === "plot" ? pick(EMPTY_PLOTS) : GROUND;
    if (kind === "field" && next() < 0.55 && shape.length === 4) {
      const [a, b, c, d] = shrink(shape, centre, 0.9) as [Point, Point, Point, Point];
      const rows = Math.min(16, Math.max(4, Math.round(Math.hypot(d[0] - a[0], d[1] - a[1]) / 13)));
      for (let i = 1; i < rows; i++) {
        const t = i / rows;
        furrows.push([
          [a[0] + (d[0] - a[0]) * t, a[1] + (d[1] - a[1]) * t],
          [b[0] + (c[0] - b[0]) * t, b[1] + (c[1] - b[1]) * t],
        ]);
      }
    }

    plots.push({
      shape,
      centre,
      depth,
      town,
      kind,
      squareFeet: Math.round((size * 0.62) / 50) * 50,
      fill,
      footprint: kind === "house" || kind === "building" ? shrink(shape, centre, kind === "house" ? 0.58 : 0.7) : [],
      height: kind === "building" ? 34 + next() * 62 : kind === "house" ? 12 + next() * 12 : 0,
      paint: Math.floor(next() * PAINTS.length),
      hasTank: next() < 0.6,
      furrows,
    });
  }

  function split(shape: Point[], level: number) {
    if (shape.length < 3) return;
    const centre = middle(shape);
    const town = smooth(-240, 380, rotate(centre)[0]);
    const wanted = 17000 - 14200 * town;
    const size = area(shape);
    if (size < 500) return;
    if (level > 5 && size < wanted * (0.75 + next() * 0.8)) return finish(shape);

    const xs = shape.map((p) => p[0]);
    const ys = shape.map((p) => p[1]);
    const wide = Math.max(...xs) - Math.min(...xs) > Math.max(...ys) - Math.min(...ys);
    const lean = (next() - 0.5) * 0.2;
    const length = Math.hypot(1, lean);
    const normal: Point = wide ? [1 / length, lean / length] : [lean / length, 1 / length];
    const shift = (next() - 0.5) * 0.26;
    const on: Point = [
      centre[0] + (Math.max(...xs) - Math.min(...xs)) * shift,
      centre[1] + (Math.max(...ys) - Math.min(...ys)) * shift,
    ];
    const gap = level < 4 ? 7 : level < 7 ? 1.5 + town * 3 : 1.1;
    split(cut(shape, on, normal, gap), level + 1);
    split(cut(shape, on, [-normal[0], -normal[1]], gap), level + 1);
  }

  const edge = REACH * 1.35;
  split(
    [
      [-edge, -edge],
      [edge, -edge],
      [edge, edge],
      [-edge, edge],
    ],
    0,
  );
  return plots.sort((a, b) => a.depth - b.depth);
}

export function makeView(width: number, height: number): View {
  const scale = Math.max(width / 1500, 0.56);
  return { width, height, scale, originX: width * (width < 700 ? 0.42 : 0.5), originY: height * 0.5 };
}

export function toScreen(point: Point, up: number, view: View): Point {
  const [x, y] = rotate(point);
  return [view.originX + x * view.scale, view.originY + (y * TILT - up) * view.scale];
}

export function plotAt(plots: Plot[], x: number, y: number, view: View): Plot | undefined {
  const ground = unrotate([(x - view.originX) / view.scale, (y - view.originY) / view.scale / TILT]);
  return plots.find((plot) => contains(plot.shape, ground));
}

/** The plot raised when the page opens: a house on the edge of the town. */
export function pickFirst(plots: Plot[], view: View): Plot | undefined {
  const target: Point = [view.width * (view.width < 700 ? 0.5 : 0.56), view.height * 0.7];
  let best: Plot | undefined;
  let nearest = Infinity;
  for (const plot of plots) {
    if (plot.kind !== "house" || plot.squareFeet < 1500 || plot.town > 0.5) continue;
    const [x, y] = toScreen(plot.centre, 0, view);
    const distance = Math.hypot(x - target[0], y - target[1]);
    if (distance < nearest) [best, nearest] = [plot, distance];
  }
  return best;
}

export interface Scene {
  /** 0 to 1 as the town rises. */
  growth: number;
  raised: ReadonlyMap<Plot, number>;
}

/** The same land at night: what is palest by day stays the lightest, on almost black ground. */
const nights = new Map<string, string>();
function night(day: string) {
  let dark = nights.get(day);
  if (!dark) {
    const parts = [1, 3, 5].map((at) => Math.round(40 * (Number.parseInt(day.slice(at, at + 2), 16) / 255) ** 3));
    dark = `rgb(${parts.join(" ")})`;
    nights.set(day, dark);
  }
  return dark;
}

export function draw(ctx: CanvasRenderingContext2D, plots: Plot[], view: View, scene: Scene) {
  const { width, height, scale } = view;
  const black = isBlack();
  const tone = black ? night : (day: string) => day;

  const trace = (shape: Point[], up: number) => {
    ctx.beginPath();
    shape.forEach((p, i) => {
      const [x, y] = toScreen(p, up, view);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
  };
  const paint = (shape: Point[], up: number, colour: string) => {
    trace(shape, up);
    ctx.fillStyle = colour;
    ctx.fill();
  };
  /** Walls that face the viewer, then the top. */
  const block = (shape: Point[], from: number, to: number, lit: string, shade: string, top: string) => {
    shape.forEach((a, i) => {
      const b = shape[(i + 1) % shape.length]!;
      const [ax, ay] = toScreen(a, from, view);
      const [bx, by] = toScreen(b, from, view);
      if (bx >= ax) return;
      const rise = (to - from) * scale;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.lineTo(bx, by - rise);
      ctx.lineTo(ax, ay - rise);
      ctx.closePath();
      ctx.fillStyle = by > ay ? lit : shade;
      ctx.fill();
    });
    paint(shape, to, top);
  };
  const seen = (plot: Plot) => {
    const [x, y] = toScreen(plot.centre, 0, view);
    return x > -120 && x < width + 120 && y > -80 && y < height + 140 * scale;
  };

  ctx.fillStyle = tone(ROAD);
  ctx.fillRect(0, 0, width, height);

  const visible = plots.filter(seen);
  for (const plot of visible) {
    if (scene.raised.get(plot)) {
      paint(plot.shape, 0, black ? "#000" : "#9b7a78");
      continue;
    }
    paint(plot.shape, 0, tone(plot.fill));
    if (plot.furrows.length) {
      ctx.strokeStyle = black ? "rgba(255,205,215,.07)" : "rgba(120,70,70,.13)";
      ctx.lineWidth = Math.max(0.6, 1.1 * scale);
      ctx.beginPath();
      for (const [a, b] of plot.furrows) {
        ctx.moveTo(...toScreen(a!, 0, view));
        ctx.lineTo(...toScreen(b!, 0, view));
      }
      ctx.stroke();
    }
  }

  for (const plot of visible) {
    const lift = (scene.raised.get(plot) ?? 0) * 34;
    if (lift) {
      block(plot.shape, 0, lift, "#f0a02f", "#c97b1c", black ? "#2a2225" : "#fff6ea");
      trace(plot.shape, lift);
      ctx.strokeStyle = black ? "#ff8fb0" : "#fff";
      ctx.lineWidth = Math.max(1.5, 2.2 * scale);
      ctx.stroke();
    }
    if (!plot.height) continue;

    const wait = Math.min(0.6, plot.town * 0.6);
    const grown = smooth(wait, wait + 0.4, scene.growth);
    if (!grown) continue;
    const top = lift + plot.height * grown;
    const [lit, shade, roof] = lift ? CHOSEN : (PAINTS[plot.paint]!.map(tone) as [string, string, string]);
    block(plot.footprint, lift, top, lit, shade, roof);

    if (plot.kind === "building" && grown === 1) {
      ctx.strokeStyle = lift ? "rgba(255,255,255,.4)" : black ? "rgba(255,205,215,.08)" : "rgba(120,60,70,.17)";
      ctx.lineWidth = Math.max(0.7, 1.5 * scale);
      ctx.beginPath();
      plot.footprint.forEach((a, i) => {
        const b = plot.footprint[(i + 1) % plot.footprint.length]!;
        if (toScreen(b, 0, view)[0] >= toScreen(a, 0, view)[0]) return;
        for (let floor = lift + 8; floor < top - 4; floor += 9) {
          ctx.moveTo(...toScreen(a, floor, view));
          ctx.lineTo(...toScreen(b, floor, view));
        }
      });
      ctx.stroke();
    }
    if (plot.hasTank && grown === 1) {
      const [x, y] = toScreen(plot.centre, top, view);
      ctx.fillStyle = lift ? "#f3c9d6" : tone("#c0a29d");
      ctx.fillRect(x - 2.6 * scale, y - 6.5 * scale, 5.2 * scale, 6.5 * scale);
    }
  }
}
