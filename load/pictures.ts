// A few drawings that all photos of the filled market share, so that its pages look complete.
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { drawing } from "../apps/server/src/demo-drawings.ts";

const sharp = createRequire(new URL("../apps/server/package.json", import.meta.url))("sharp");

const TYPES = ["home", "flat", "building", "commercial_unit", "plot", "farmland", "project"];
const EACH = 8;
const VIEWS = 6;
const WIDTHS = [480, 960, 1200];

export async function draw(filesDir: string): Promise<void> {
  for (const type of TYPES) {
    for (let index = 0; index < EACH; index++) {
      for (let view = 0; view < VIEWS; view++) {
        const folder = join(filesDir, "public", `sample-${type}-${index}-${view}`);
        await mkdir(folder, { recursive: true });
        const picture = drawing(index, view, type);
        for (const width of WIDTHS) {
          await sharp(picture)
            .resize(width)
            .webp({ effort: 1 })
            .toFile(join(folder, `${width}.webp`));
        }
      }
    }
  }
}

/** The sizes of a photo as SQL. `seed` and `view` are whole numbers. */
export const sizesOf = (type: string, seed: string, view: string) => `(select jsonb_agg(jsonb_build_object(
  'width', width, 'height', width * 3 / 4,
  'url', '/v1/files/sample-' || ${type} || '-' || abs(${seed} % ${EACH}) || '-' || abs(${view} % ${VIEWS}) || '/' || width || '.webp') order by width)
  from unnest(array[${WIDTHS.join(",")}]) width)`;
