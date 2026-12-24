/** Drawn scenes for the demonstration data, plainly drawings and not photos. */

interface Palette {
  sky: string;
  wall: string;
  accent: string;
  trim: string;
  soft: string;
  floor: string;
}

const PALETTES = (
  [
    ["#bfe0ee", "#f3dfb8", "#a8452a", "#5b3426", "#8fb8c4", "#c89b6d"],
    ["#d5e8d4", "#eef0ea", "#0b6b63", "#123c3a", "#e0a64a", "#b98a62"],
    ["#f8dcc4", "#fbf3e6", "#2f4b7c", "#1d2c4a", "#d9776a", "#a9805c"],
    ["#cfd9f2", "#f1c9a5", "#6b3f69", "#3a2440", "#7fae8d", "#d2ad80"],
    ["#c6ece8", "#f7e7a9", "#3f6f3a", "#24401f", "#c96f4a", "#9d7250"],
    ["#e9d9ee", "#dbe7ee", "#b0562f", "#4a2a1c", "#4f8f9c", "#c4a07a"],
  ] as const
).map(([sky, wall, accent, trim, soft, floor]): Palette => ({ sky, wall, accent, trim, soft, floor }));

const rect = (x: number, y: number, w: number, h: number, fill: string, extra = "") =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;
const shape = (points: string, fill: string, extra = "") => `<polygon points="${points}" fill="${fill}" ${extra}/>`;
const dot = (x: number, y: number, r: number, fill: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const shadow = (x: number, y: number, rx: number) =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${rx / 8}" fill="#000" opacity=".16"/>`;
const words = (x: number, y: number, text: string, size = 30) =>
  `<text x="${x}" y="${y}" font-family="sans-serif" font-size="${size}" text-anchor="middle" fill="#24303a">${text}</text>`;

const tree = (x: number, y: number, s: number) =>
  shadow(x, y, 70 * s) +
  rect(x - 9 * s, y - 100 * s, 18 * s, 100 * s, "#7a5236") +
  dot(x, y - 140 * s, 65 * s, "#4f8a4c") +
  dot(x - 40 * s, y - 110 * s, 45 * s, "#5f9c55") +
  dot(x + 38 * s, y - 118 * s, 48 * s, "#3f7a43");

const outdoors = (p: Palette, seed: number, ground = "#a9c48a") =>
  rect(0, 0, 1200, 900, p.sky) +
  dot(160 + ((seed * 197) % 880), 130, 58, "#f6c445") +
  `<g fill="#fff" opacity=".8"><ellipse cx="${250 + ((seed * 131) % 600)}" cy="200" rx="110" ry="30"/><ellipse cx="${800 - ((seed * 89) % 500)}" cy="110" rx="80" ry="22"/></g>` +
  `<path d="M0 560 Q220 470 460 545 T900 530 T1200 540 V900 H0Z" fill="#8fb287"/>` +
  rect(0, 590, 1200, 310, ground);

const windows = (p: Palette, x: number, y: number, cols: number, rows: number, dx: number, dy: number) => {
  let out = "";
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const [wx, wy] = [x + c * dx, y + r * dy];
      out += rect(wx - 6, wy - 6, dx * 0.55 + 12, dy * 0.55 + 12, p.trim);
      out += rect(wx, wy, dx * 0.55, dy * 0.55, "#a9d3df");
      out += shape(`${wx},${wy} ${wx + dx * 0.3},${wy} ${wx},${wy + dy * 0.4}`, "#fff", 'opacity=".45"');
    }
  }
  return out;
};

function building(p: Palette, type: string, seed: number): string {
  const floors = type === "home" ? 1 + (seed % 2) : type === "flat" || type === "project" ? 5 : 3;
  const top = 690 - floors * (type === "home" ? 160 : 95) - 40;
  const block = (x: number, w: number, y: number) =>
    shadow(x + w / 2 + 40, 695, w * 0.65) +
    shape(`${x + w},${y} ${x + w + 80},${y - 40} ${x + w + 80},650 ${x + w},690`, p.accent) +
    rect(x, y, w, 690 - y, p.wall) +
    (type === "home" && seed % 3 !== 0
      ? shape(`${x - 30},${y} ${x + w / 2},${y - 130} ${x + w + 30},${y}`, p.accent)
      : rect(x - 14, y - 18, w + 28, 22, p.trim)) +
    windows(p, x + 45, y + 35, Math.floor((w - 40) / 130), floors, 130, (690 - y - 120) / floors) +
    rect(x + w / 2 - 45, 590, 90, 100, p.trim) +
    dot(x + w / 2 + 25, 640, 6, "#f6c445") +
    (type === "home" || type === "flat" ? "" : rect(x + 20, 555, w - 40, 30, p.soft));
  return type === "project" ? block(150, 300, top + 60) + block(640, 300, top) : block(330, 540, top);
}

const car = (x: number, y: number, fill: string) =>
  shadow(x + 110, y + 62, 130) +
  `<path d="M${x} ${y + 45} v-30 l45 -8 30 -38 h85 l35 40 30 8 v28Z" fill="${fill}"/>` +
  shape(`${x + 58},${y + 6} ${x + 80},${y - 22} ${x + 150},${y - 22} ${x + 178},${y + 8}`, "#cfe6ee") +
  dot(x + 52, y + 48, 24, "#222") +
  dot(x + 175, y + 48, 24, "#222");

const road = (from: number) =>
  shape(`${from},590 ${from + 60},590 1150,900 250,900`, "#6d7178") +
  shape(`${from + 29},600 ${from + 33},600 720,900 680,900`, "#f4e7a1");

const room = (p: Palette, seed: number) =>
  rect(0, 0, 1200, 900, p.wall) +
  shape("0,0 180,90 180,600 0,900", "#000", 'opacity=".1"') +
  shape("1200,0 1020,90 1020,600 1200,900", "#000", 'opacity=".06"') +
  shape("0,0 1200,0 1020,90 180,90", "#fff", 'opacity=".7"') +
  shape("180,600 1020,600 1200,900 0,900", p.floor) +
  [0, 1, 2, 3, 4, 5, 6]
    .map((i) => `<path d="M${180 + i * 140} 600 L${i * 200} 900" stroke="#000" opacity=".15" stroke-width="3"/>`)
    .join("") +
  rect(seed % 2 ? 230 : 690, 170, 280, 230, p.trim) +
  rect(seed % 2 ? 245 : 705, 185, 250, 200, p.sky) +
  dot(seed % 2 ? 440 : 900, 235, 28, "#f6c445") +
  rect(seed % 2 ? 367 : 827, 185, 8, 200, p.trim) +
  shape(seed % 2 ? "245,385 495,385 640,800 330,800" : "705,385 955,385 870,800 560,800", "#fff", 'opacity=".18"');

const plant = (x: number, y: number) =>
  shadow(x, y, 55) +
  shape(`${x - 35},${y - 70} ${x + 35},${y - 70} ${x + 25},${y} ${x - 25},${y}`, "#b5653f") +
  dot(x, y - 120, 48, "#4f8a4c") +
  dot(x - 28, y - 95, 30, "#3f7a43") +
  dot(x + 30, y - 100, 32, "#5f9c55");

function living(p: Palette, seed: number): string {
  return (
    room(p, seed) +
    shadow(520, 760, 320) +
    rect(260, 500, 500, 160, p.accent, 'rx="30"') +
    rect(230, 600, 560, 130, p.accent, 'rx="28"') +
    rect(290, 590, 215, 65, p.soft, 'rx="18"') +
    rect(515, 590, 215, 65, p.soft, 'rx="18"') +
    shape("520,760 860,760 900,800 500,800", p.trim) +
    rect(530, 800, 14, 50, p.trim) +
    rect(860, 800, 14, 50, p.trim) +
    plant(970, 720)
  );
}

function kitchen(p: Palette, seed: number): string {
  let cupboards = "";
  for (let i = 0; i < 5; i++) {
    cupboards += rect(220 + i * 152, 560, 140, 180, p.accent) + rect(280 + i * 152, 585, 20, 50, "#eee");
    if (seed % 2 ? i > 2 : i < 2) cupboards += rect(220 + i * 152, 170, 140, 190, p.soft);
  }
  return (
    room(p, seed + (seed % 2 ? 0 : 1)) +
    cupboards +
    rect(200, 530, 800, 35, p.trim) +
    rect(430, 500, 170, 30, "#333") +
    rect(455, 450, 90, 55, "#b9c2c8", 'rx="10"') +
    `<path d="M780 530 v-70 q40 -35 70 0" fill="none" stroke="#8a949b" stroke-width="12"/>` +
    dot(680, 505, 28, "#d9534f") +
    dot(720, 510, 22, "#f6c445")
  );
}

function bedroom(p: Palette, seed: number): string {
  return (
    room(p, seed + 1) +
    shadow(600, 800, 360) +
    rect(360, 390, 480, 230, p.trim, 'rx="20"') +
    shape("370,560 830,560 940,790 260,790", "#f7f5ef") +
    shape("330,650 870,650 940,790 260,790", p.accent) +
    rect(420, 520, 160, 70, "#fff", 'rx="24"') +
    rect(620, 520, 160, 70, "#fff", 'rx="24"') +
    rect(260, 790, 680, 40, p.trim) +
    rect(190, 600, 110, 130, p.soft) +
    rect(236, 540, 16, 60, p.trim) +
    shape("205,550 285,550 265,485 225,485", "#f6c445")
  );
}

function balcony(p: Palette, seed: number): string {
  let rails = "";
  for (let x = 40; x < 1200; x += 75) rails += rect(x, 600, 12, 160, p.trim);
  return (
    outdoors(p, seed + 2) +
    tree(200, 640, 1) +
    tree(980, 660, 1.3) +
    rect(520, 430, 180, 200, p.wall) +
    windows(p, 545, 460, 2, 2, 75, 75) +
    shape("0,720 1200,720 1200,900 0,900", p.floor) +
    rails +
    rect(0, 585, 1200, 26, p.trim) +
    plant(130, 830) +
    shadow(820, 850, 120) +
    rect(760, 720, 130, 20, p.accent) +
    rect(760, 640, 20, 100, p.accent) +
    rect(770, 740, 12, 100, p.accent) +
    rect(868, 740, 12, 100, p.accent)
  );
}

function interior(p: Palette, seed: number): string {
  const desk = (x: number, y: number) =>
    shadow(x + 120, y + 130, 160) +
    rect(x + 70, y - 90, 100, 70, "#2b3138") +
    rect(x, y, 240, 24, p.trim) +
    rect(x + 12, y + 24, 14, 100, p.trim) +
    rect(x + 214, y + 24, 14, 100, p.trim) +
    rect(x + 80, y + 50, 80, 70, p.accent, 'rx="14"');
  return room(p, seed) + desk(230, 580) + desk(700, 580) + desk(430, 700) + plant(1060, 760);
}

function entrance(p: Palette, seed: number): string {
  return (
    outdoors(p, seed + 4, "#c9bfae") +
    rect(200, 180, 800, 520, p.wall) +
    rect(380, 270, 440, 40, p.accent) +
    rect(440, 340, 320, 360, p.trim) +
    rect(455, 355, 140, 345, "#a9d3df") +
    rect(605, 355, 140, 345, "#a9d3df") +
    rect(575, 510, 8, 60, "#eee") +
    rect(617, 510, 8, 60, "#eee") +
    shape("400,700 800,700 860,750 340,750", "#b8ab97") +
    shape("340,750 860,750 920,800 280,800", "#9d917f") +
    plant(320, 710) +
    plant(880, 710)
  );
}

function parking(p: Palette, seed: number): string {
  let lines = "";
  for (let i = 0; i < 6; i++)
    lines += shape(`${150 + i * 180},680 ${158 + i * 180},680 ${i * 240 + 8},900 ${i * 240},900`, "#eee");
  return (
    outdoors(p, seed + 1, "#8b8f94") +
    rect(120, 250, 960, 380, p.wall) +
    windows(p, 170, 290, 7, 3, 130, 110) +
    lines +
    car(150 + (seed % 3) * 40, 720, p.accent) +
    car(720, 750, p.soft) +
    tree(1120, 680, 0.9)
  );
}

function street(p: Palette, seed: number, type: string): string {
  return (
    outdoors(p, seed + 3) +
    road(560) +
    `<g transform="translate(-20 250) scale(.55)">${building(p, type, seed)}</g>` +
    `<g transform="translate(690 290) scale(.45)">${building(PALETTES[(seed + 2) % 6]!, "home", seed + 1)}</g>` +
    tree(130, 760, 1.2) +
    tree(1050, 720, 1) +
    tree(780, 640, 0.6) +
    car(560, 700, p.soft)
  );
}

function plan(p: Palette, seed: number, land: boolean): string {
  const [w, h] = [620 + (seed % 3) * 60, 460 + (seed % 2) * 50];
  const [x, y] = [600 - w / 2, 440 - h / 2];
  const line = 'stroke="#24303a" stroke-width="8"';
  const rooms = land
    ? shape(`${x},${y} ${x + w},${y} ${x + w},${y + h} ${x},${y + h}`, p.soft, `${line} stroke-dasharray="24 14"`) +
      words(600, 450, "Example plot", 36)
    : rect(x, y, w, h, p.wall, line) +
      rect(x, y, w * 0.55, h * 0.6, p.soft, line) +
      rect(x + w * 0.55, y, w * 0.45, h * 0.4, p.sky, line) +
      rect(x, y + h * 0.6, w * 0.35, h * 0.4, p.floor, line) +
      words(x + w * 0.27, y + h * 0.32, "Hall") +
      words(x + w * 0.77, y + h * 0.22, "Room") +
      words(x + w * 0.17, y + h * 0.82, "Store");
  return (
    rect(0, 0, 1200, 900, "#faf7ef") +
    rooms +
    words(600, y - 30, `${30 + (seed % 4) * 5} ft`) +
    words(x - 60, 450, `${40 + (seed % 3) * 10} ft`) +
    rect(80, y + h + 40, 1040, 80, "#8b8f94") +
    words(600, y + h + 92, "Road") +
    shape("1110,70 1135,140 1110,125 1085,140", p.accent) +
    words(1110, 180, "N")
  );
}

const fence = (p: Palette, y: number) => {
  let out = rect(60, y - 45, 1080, 8, p.trim) + rect(60, y - 20, 1080, 8, p.trim);
  for (let x = 60; x <= 1140; x += 120) out += rect(x, y - 70, 18, 90, "#d8d2c4") + rect(x, y - 70, 18, 20, p.accent);
  return out;
};

const furrows = (soil: string) =>
  shape("0,620 1200,620 1200,900 0,900", soil) +
  [0, 1, 2, 3, 4, 5, 6, 7, 8]
    .map((i) => `<path d="M${420 + i * 45} 620 L${i * 190 - 160} 900" stroke="#5f8f3e" stroke-width="16"/>`)
    .join("");

function land(p: Palette, seed: number, view: number, farm: boolean): string {
  const ground = farm ? furrows("#9c7a4d") : rect(0, 620, 1200, 280, "#c4a671");
  const trees = tree(120 + (seed % 3) * 50, 640, 0.9) + tree(1040, 625, 0.7) + tree(860, 610, 0.5);
  if (view === 0) {
    return (
      outdoors(p, seed) +
      ground +
      trees +
      fence(p, 700) +
      rect(0, 760, 1200, 140, "#6d7178") +
      rect(0, 825, 1200, 10, "#f4e7a1")
    );
  }
  if (view === 1) return outdoors(p, seed + 1) + ground + trees + fence(p, 660) + fence(p, 840);
  if (view === 2) return outdoors(p, seed + 2) + ground + road(520) + trees + fence(p, 640) + car(520, 690, p.accent);
  if (view === 3) return plan(p, seed, true);
  if (view === 4) {
    return (
      outdoors(p, seed + 4) +
      `<path d="M0 700 Q400 620 700 720 T1200 700 V780 Q900 830 650 780 T0 790Z" fill="#6fb3c9"/>` +
      `<g transform="translate(60 330) scale(.45)">${building(p, "home", seed)}</g>` +
      trees +
      tree(640, 650, 1.1)
    );
  }
  let pebbles = "";
  for (let i = 0; i < 90; i++) {
    pebbles += dot(
      (i * 137 + seed * 53) % 1200,
      640 + ((i * 71) % 250),
      4 + (i % 5) * 3,
      i % 2 ? "#6e4c31" : "#b58a5c",
    );
  }
  return outdoors(p, seed + 5) + rect(0, 600, 1200, 300, seed % 2 ? "#8a5a38" : "#6b5140") + pebbles + plant(300, 790);
}

function scene(index: number, view: number, type: string): string {
  const p = PALETTES[index % PALETTES.length]!;
  if (type === "plot" || type === "farmland") return land(p, index, view, type === "farmland");
  if (view === 0) return outdoors(p, index) + tree(150, 700, 1.1) + building(p, type, index) + tree(1080, 730, 0.9);
  if (type === "home" || type === "flat") {
    if (view === 1) return street(p, index, type);
    return [living, kitchen, bedroom, balcony][view - 2]!(p, index);
  }
  if (view === 1) return type === "project" ? living(p, index) : interior(p, index);
  if (view === 2) return entrance(p, index);
  if (view === 3) return parking(p, index);
  if (view === 4) return plan(p, index, false);
  return street(p, index, type);
}

export const DRAWINGS_EACH = 6;

export function drawing(index: number, view: number, type: string): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">${scene(index, view, type)}</svg>`,
  );
}
