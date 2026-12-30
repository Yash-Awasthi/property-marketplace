import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

/** Free photos for the demonstration data. The site says on each of these properties that it does not exist. */
const FOLDER = fileURLToPath(new URL("../demo-photos/", import.meta.url));

const HOUSE = [40, 23, 22, 30, 88, 63, 1, 0, 59, 4];
const FLAT = [33, 35, 34, 57, 7, 75];
const BUILDING = [34, 75, 57, 74, 71];
const PROJECT = [71, 75, 56, 33, 34];
const SITE = [72];
const LAND = [68, 15, 37];
const LIVING = [3, 9, 11, 26, 31, 41, 48, 83, 84, 10, 27, 58, 85];
const BED = [28, 44, 49, 50, 86];
const KITCHEN = [29, 82, 89, 80, 13, 81];
const BATH = [32, 45];
const OFFICE = [17, 54, 70, 16, 55];
const SHOP = [19, 77, 78];
const PG = [51, 50, 52];

const BUILT = [BUILDING, OFFICE, SHOP, OFFICE, BUILDING];
const VIEWS: Record<string, number[][]> = {
  home: [HOUSE, LIVING, KITCHEN, BED, BATH, LIVING],
  flat: [FLAT, LIVING, KITCHEN, BED, BATH, LIVING],
  plot: [LAND, LAND, LAND, LAND],
  farmland: [LAND, LAND, LAND, LAND],
  project: [PROJECT, SITE, LIVING, KITCHEN, BED, PROJECT],
  commercial_unit: [SHOP, OFFICE, OFFICE, BUILDING],
  pg: [PG, BED, KITCHEN, BATH, LIVING],
};
const viewsOf = (type: string) => VIEWS[type] ?? BUILT;

export const photosOf = (type: string) => viewsOf(type).length;

/** Always the same photo for the same place. Cut a little differently each time, so that no two files are equal. */
export function demoPhoto(index: number, view: number, type: string) {
  const views = viewsOf(type);
  const from = views[view % views.length]!;
  // The second time a kind of room comes up in one listing it is another room.
  const before = views.slice(0, view).filter((set) => set === from).length;
  const file = from[(index + before) % from.length]!;
  const width = 1360 - ((index * 7) % 23) * 8;
  const height = Math.round((width * 3) / 4);
  const left = (index * 31) % (1361 - width);
  const top = (index * 17) % (1021 - height);
  return sharp(join(FOLDER, `${file}.webp`)).extract({ left, top, width, height });
}
