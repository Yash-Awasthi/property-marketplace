/** Small drawings for pages that have little else to show. Boxes on a plot, seen from the same corner as the land model. */

type Point = [across: number, back: number, up: number];
type Colours = [top: string, left: string, right: string];

const WALL: Colours = ["#fffaf6", "#e9d8d1", "#f4e8e2"];
const ROOF: Colours = ["#9d2149", "#6b1130", "#7d1538"];
const LAND: Colours = ["#f3e2d8", "#d9bfb2", "#e6cfc3"];
const GOLD: Colours = ["#f8bf66", "#c97d14", "#e59524"];
const DARK: Colours = ["#5b454c", "#3a2a30", "#4a373d"];
const PALE: Colours = ["#fbf6f4", "#efe5e2", "#f6eeeb"];

const flat = ([x, y, z]: Point) => `${(160 + (x - y) * 11).toFixed(1)},${(66 + (x + y) * 5.6 - z * 11).toFixed(1)}`;
const face = (points: Point[], fill: string, key: string) => (
  <polygon key={key} points={points.map(flat).join(" ")} fill={fill} />
);

function Box({ at: [x, y, z], size: [w, d, h], is }: { at: Point; size: Point; is: Colours }) {
  const top = z + h;
  return (
    <g strokeLinejoin="round">
      {face(
        [
          [x, y + d, z],
          [x + w, y + d, z],
          [x + w, y + d, top],
          [x, y + d, top],
        ],
        is[1],
        "left",
      )}
      {face(
        [
          [x + w, y, z],
          [x + w, y + d, z],
          [x + w, y + d, top],
          [x + w, y, top],
        ],
        is[2],
        "right",
      )}
      {face(
        [
          [x, y, top],
          [x + w, y, top],
          [x + w, y + d, top],
          [x, y + d, top],
        ],
        is[0],
        "top",
      )}
    </g>
  );
}

/** A small house: walls and a lid in the colour of the brand. */
const House = ({ at: [x, y, z], is = ROOF, wall = WALL }: { at: Point; is?: Colours; wall?: Colours }) => (
  <>
    <Box at={[x, y, z]} size={[4, 4, 2.4]} is={wall} />
    <Box at={[x - 0.3, y - 0.3, z + 2.4]} size={[4.6, 4.6, 0.6]} is={is} />
  </>
);

const Plot = () => <Box at={[0, 0, -0.9]} size={[12, 12, 0.9]} is={LAND} />;
const outline = (x: number, y: number, size: number) =>
  (
    [
      [x, y, 0],
      [x + size, y, 0],
      [x + size, y + size, 0],
      [x, y + size, 0],
    ] as Point[]
  )
    .map(flat)
    .join(" ");
const Empty = () => (
  <polygon
    points={outline(3.5, 3.5, 5)}
    fill="#fff"
    fillOpacity="0.5"
    stroke="#7d1538"
    strokeWidth="2.5"
    strokeDasharray="7 6"
  />
);

export type SceneName = "empty" | "gate" | "wall" | "crowd" | "broken" | "building" | "cut" | "ended";

const SCENES: Record<SceneName, () => React.ReactNode> = {
  // A plot marked out, a pin over it and nothing there.
  empty: () => (
    <>
      <Plot />
      <Empty />
      <ellipse cx="160" cy="133" rx="11" ry="5" fill="#5a0d27" opacity="0.22" />
      <path d="M160 131c0 0 21-25 21-42a21 21 0 1 0-42 0c0 17 21 42 21 42Z" fill="#7d1538" />
      <circle cx="160" cy="88" r="8" fill="#fff" />
    </>
  ),
  gate: () => (
    <>
      <Plot />
      <House at={[2, 2, 0]} />
      <Box at={[1, 10, 0]} size={[0.8, 0.8, 3]} is={GOLD} />
      <Box at={[1.8, 10.2, 1.5]} size={[7.4, 0.4, 0.5]} is={GOLD} />
      <Box at={[9.2, 10, 0]} size={[0.8, 0.8, 3]} is={GOLD} />
    </>
  ),
  wall: () => (
    <>
      <Plot />
      <Box at={[1, 1, 0]} size={[0.6, 10, 1.6]} is={DARK} />
      <Box at={[1.6, 1, 0]} size={[9.4, 0.6, 1.6]} is={DARK} />
      <House at={[4, 4, 0]} />
      <Box at={[10.4, 1.6, 0]} size={[0.6, 9.4, 1.6]} is={DARK} />
      <Box at={[1, 10.4, 0]} size={[9.4, 0.6, 1.6]} is={DARK} />
    </>
  ),
  crowd: () => (
    <>
      <Plot />
      {[0, 1, 2].flatMap((back) =>
        [0, 1, 2].map((across) => (
          <g key={`${across}${back}`}>
            <Box
              at={[across * 4 + 0.6, back * 4 + 0.6, 0]}
              size={[2.8, 2.8, 1.8 + ((across * 2 + back) % 3)]}
              is={WALL}
            />
            <Box
              at={[across * 4 + 0.4, back * 4 + 0.4, 1.8 + ((across * 2 + back) % 3)]}
              size={[3.2, 3.2, 0.4]}
              is={across === 1 && back === 2 ? GOLD : ROOF}
            />
          </g>
        )),
      )}
    </>
  ),
  broken: () => (
    <>
      <Plot />
      <Box at={[3, 3, 0]} size={[5, 5, 2.8]} is={WALL} />
      <g transform="rotate(13 176 60) translate(8 -20)">
        <Box at={[2.6, 2.6, 2.8]} size={[5.8, 5.8, 0.8]} is={ROOF} />
      </g>
      <Box at={[9.6, 6, 0]} size={[1, 1, 0.8]} is={GOLD} />
      <Box at={[8.6, 9.4, 0]} size={[1.2, 0.9, 0.6]} is={ROOF} />
    </>
  ),
  building: () => (
    <>
      <Plot />
      <Box at={[1, 1, 0]} size={[0.7, 0.7, 9]} is={GOLD} />
      <Box at={[0.2, 1.1, 8.2]} size={[8.4, 0.5, 0.6]} is={GOLD} />
      <Box at={[7, 1.2, 5]} size={[0.15, 0.15, 3.2]} is={DARK} />
      <Box at={[6.2, 0.6, 4.4]} size={[1.8, 1.8, 0.6]} is={ROOF} />
      <Box at={[4, 5, 0]} size={[5.4, 5, 1.4]} is={WALL} />
      <Box at={[4, 5, 1.4]} size={[0.6, 5, 1.6]} is={WALL} />
      <Box at={[4.6, 5, 1.4]} size={[4.8, 0.6, 1.6]} is={WALL} />
    </>
  ),
  cut: () => (
    <>
      <Plot />
      <House at={[1.6, 2, 0]} />
      <Box at={[9.6, 1, 0]} size={[0.5, 0.5, 6]} is={DARK} />
      <Box at={[9.6, 10, 0]} size={[0.5, 0.5, 6]} is={DARK} />
      <path d="M266 56 C258 74 250 78 243 76" fill="none" stroke="#7d1538" strokeWidth="2.5" strokeLinecap="round" />
      <path
        d="M162 107 C178 122 194 118 204 104"
        fill="none"
        stroke="#7d1538"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </>
  ),
  ended: () => (
    <>
      <Plot />
      <g opacity="0.55">
        <House at={[4, 4, 0]} is={PALE} wall={PALE} />
      </g>
      <polygon points={outline(3.5, 3.5, 5)} fill="none" stroke="#7d1538" strokeWidth="2.5" strokeDasharray="7 6" />
      <Box at={[9, 9.4, 0]} size={[0.4, 0.4, 2.4]} is={DARK} />
      <Box at={[7.8, 9.5, 2.2]} size={[2.8, 0.3, 1.5]} is={ROOF} />
    </>
  ),
};

export function Scene({ name }: { name: SceneName }) {
  const Drawn = SCENES[name];
  return (
    <svg viewBox="16 -44 288 258" aria-hidden="true" style={{ display: "block", width: "100%", height: "auto" }}>
      <ellipse cx="160" cy="146" rx="138" ry="60" fill="#5a0d27" opacity="0.07" />
      <Drawn />
    </svg>
  );
}
