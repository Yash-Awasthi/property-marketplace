import sharp from "sharp";

/** One of the three squares in the corners of a QR code: its middle and the width of one dot. */
interface Corner {
  x: number;
  y: number;
  dot: number;
  seen: number;
}

/** Widths of dark, light, dark, light, dark through a corner square are 1, 1, 3, 1, 1. */
function square(runs: number[]): number | null {
  const dot = runs.reduce((sum, run) => sum + run, 0) / 7;
  const fits = runs.every((run, i) => Math.abs(run - dot * (i === 2 ? 3 : 1)) <= dot * (i === 2 ? 1.5 : 0.7));
  return dot >= 1 && fits ? dot : null;
}

/** The same five runs going up and down through a point, to leave out stripes and letters. */
function upright(dark: (x: number, y: number) => boolean, x: number, y: number, height: number) {
  const runs = [0, 0, 0, 0, 0];
  for (const step of [-1, 1]) {
    let at = step === -1 ? y : y + 1;
    for (let run = 2; run >= 0 && run <= 4; run += step) {
      while (at >= 0 && at < height && dark(x, at) === (run % 2 === 0)) {
        runs[run]!++;
        at += step;
      }
    }
  }
  return square(runs);
}

function corners(pixels: Buffer, width: number, height: number): Corner[] {
  const dark = (x: number, y: number) => pixels[y * width + x]! < 128;
  const found: Corner[] = [];
  for (let y = 0; y < height; y++) {
    const starts = [0];
    for (let x = 1; x < width; x++) if (dark(x, y) !== dark(x - 1, y)) starts.push(x);
    starts.push(width);
    for (let i = 0; i + 5 < starts.length; i++) {
      if (!dark(starts[i]!, y)) continue;
      const across = square([0, 1, 2, 3, 4].map((run) => starts[i + run + 1]! - starts[i + run]!));
      if (!across) continue;
      const x = Math.floor((starts[i + 2]! + starts[i + 3]!) / 2);
      const down = upright(dark, x, y, height);
      if (!down || Math.abs(down - across) > across * 0.5) continue;
      const near = found.find((c) => Math.abs(c.x - x) < 4 * c.dot && Math.abs(c.y - y) < 4 * c.dot);
      if (!near) found.push({ x, y, dot: across, seen: 1 });
      else {
        near.x = (near.x * near.seen + x) / (near.seen + 1);
        near.y = (near.y * near.seen + y) / (near.seen + 1);
        near.seen++;
      }
    }
  }
  return found.filter((corner) => corner.seen > 1).slice(0, 30);
}

/** The squares to paint over: three corners at a right angle with equal sides make one code. */
function codes(list: Corner[]) {
  const boxes: { left: number; top: number; right: number; bottom: number }[] = [];
  for (const a of list) {
    for (const b of list) {
      for (const c of list) {
        if (b === a || c === a || b.x < c.x) continue;
        const [ux, uy, vx, vy] = [b.x - a.x, b.y - a.y, c.x - a.x, c.y - a.y];
        const [u, v] = [Math.hypot(ux, uy), Math.hypot(vx, vy)];
        const alike = [b, c].every((other) => Math.abs(other.dot - a.dot) < a.dot * 0.4);
        if (!alike || u < a.dot * 10 || Math.abs(u - v) > u * 0.15 || Math.abs(ux * vx + uy * vy) > u * v * 0.15) {
          continue;
        }
        const xs = [a.x, b.x, c.x, b.x + c.x - a.x];
        const ys = [a.y, b.y, c.y, b.y + c.y - a.y];
        const edge = a.dot * 5;
        boxes.push({
          left: Math.min(...xs) - edge,
          top: Math.min(...ys) - edge,
          right: Math.max(...xs) + edge,
          bottom: Math.max(...ys) + edge,
        });
      }
    }
  }
  return boxes;
}

/** Paints black over every QR code found. Null when none is found. */
export async function coverCodes(picture: Buffer): Promise<Buffer | null> {
  const { data, info } = await sharp(picture)
    .flatten({ background: "#fff" })
    .greyscale()
    .normalise()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const grey = info.channels === 1 ? data : Buffer.from(data.filter((_, i) => i % info.channels === 0));
  const boxes = codes(corners(grey, info.width, info.height));
  if (!boxes.length) return null;
  const black = boxes.map((box) => {
    const left = Math.max(0, Math.floor(box.left));
    const top = Math.max(0, Math.floor(box.top));
    const width = Math.min(info.width, Math.ceil(box.right)) - left;
    const height = Math.min(info.height, Math.ceil(box.bottom)) - top;
    return { input: { create: { width, height, channels: 3 as const, background: "#000" } }, left, top };
  });
  return sharp(picture).composite(black).png().toBuffer();
}
