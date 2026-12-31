import { z } from "zod";
import { AppError } from "./errors.ts";
import { soundsOf } from "./names.ts";

export const MOST_ROWS = 30_000;

export interface Problem {
  line: number;
  column: string;
  message: string;
}

/** Separated by the given mark, with quotes around a value that holds a comma, a quote or a line break. */
export function readCsv(text: string, mark = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < source.length; i++) {
    const letter = source[i]!;
    if (quoted) {
      if (letter !== '"') value += letter;
      else if (source[i + 1] === '"') value += source[++i];
      else quoted = false;
    } else if (letter === '"' && !value) quoted = true;
    else if (letter === mark || letter === "\n") {
      row.push(value.trim());
      value = "";
      if (letter === "\n") {
        rows.push(row);
        row = [];
      }
    } else value += letter;
  }
  if (value || row.length) rows.push([...row, value.trim()]);
  return rows;
}

const list = z.string().transform((text) =>
  text
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean),
);
const optional = z
  .string()
  .max(200)
  .transform((text) => text || null);
const name = z.string().min(1).max(120);
const code = z.string().regex(/^[A-Za-z0-9._-]{1,80}$/);
/** An empty cell is not zero. */
const number = (min: number, max: number) => z.string().min(1).pipe(z.coerce.number<string>().min(min).max(max));
const latitude = number(6, 38);
const longitude = number(68, 98);

const locality = z
  .object({
    code,
    old_code: code.or(z.literal("")).transform((text) => text || null),
    kind: z.enum(["state", "district", "city", "locality"]),
    state: z.string().regex(/^[A-Z]{2}$/),
    district: z.string().max(120),
    tehsil: optional,
    name_en: name,
    name_hi: optional,
    aliases: list,
    latitude,
    longitude,
    radius_km: z
      .literal("")
      .transform(() => null)
      .or(number(0.01, 999)),
    pin_codes: list.pipe(z.array(z.string().regex(/^[1-9][0-9]{5}$/))),
    parent: code.or(z.literal("")).transform((text) => text || null),
  })
  .refine((row) => row.kind === "state" || row.district, { path: ["district"], message: "Name the district" })
  .transform((row) => ({
    code: row.code,
    oldCode: row.old_code,
    kind: row.kind,
    state: row.state,
    district: row.district || row.name_en,
    tehsil: row.tehsil,
    nameEn: row.name_en,
    nameHi: row.name_hi,
    aliases: row.aliases,
    latitude: row.latitude,
    longitude: row.longitude,
    radiusKm: row.radius_km,
    pinCodes: row.pin_codes,
    parent: row.parent,
  }));

const landmark = z
  .object({
    kind: z.enum(["metro", "rail", "bus", "airport", "school", "college", "hospital", "market", "park", "office"]),
    name_en: name,
    name_hi: optional,
    latitude,
    longitude,
    source: z.string().min(3).max(200),
    licence: optional,
    seen_on: z
      .literal("")
      .transform(() => null)
      .or(z.iso.date()),
  })
  .transform((row) => ({
    kind: row.kind,
    nameEn: row.name_en,
    nameHi: row.name_hi,
    latitude: row.latitude,
    longitude: row.longitude,
    source: row.source,
    licence: row.licence,
    seenOn: row.seen_on,
  }));

export type LocalityRow = z.output<typeof locality> & { line: number };
export type LandmarkRow = z.output<typeof landmark> & { line: number };

/** The columns a file may leave out. */
const MAY_LACK = new Set([
  "old_code",
  "tehsil",
  "name_hi",
  "aliases",
  "radius_km",
  "pin_codes",
  "parent",
  "licence",
  "seen_on",
]);
const COLUMNS = {
  locality: Object.keys(locality.in.shape),
  landmark: Object.keys(landmark.in.shape),
};

export const wrongFile = (lines: Problem[]) => {
  const [first] = lines;
  return new AppError("BAD_REQUEST", {
    fields: { file: `Line ${first!.line}, ${first!.column}: ${first!.message}` },
    problems: { file: { code: "wrong" } },
    extra: { lines: lines.slice(0, 50), wrongLines: lines.length },
  });
};

export function readPlaces(kind: "locality", text: string): LocalityRow[];
export function readPlaces(kind: "landmark", text: string): LandmarkRow[];
export function readPlaces(kind: "locality" | "landmark", text: string): (LocalityRow | LandmarkRow)[] {
  const [header = [], ...lines] = readCsv(text);
  const missing = COLUMNS[kind].filter((column) => !header.includes(column) && !MAY_LACK.has(column));
  if (missing.length) throw wrongFile([{ line: 1, column: missing.join(), message: "Columns are missing" }]);
  const filled = lines.filter((cells) => cells.some(Boolean)).length;
  if (!filled || lines.length > MOST_ROWS) {
    throw wrongFile([{ line: 1, column: "file", message: `A file holds 1 to ${MOST_ROWS} places` }]);
  }
  const schema = kind === "locality" ? locality : landmark;
  const problems: Problem[] = [];
  const rows: (LocalityRow | LandmarkRow)[] = [];
  lines.forEach((cells, index) => {
    if (cells.every((cell) => !cell)) return;
    const line = index + 2;
    const found = schema.safeParse(
      Object.fromEntries(COLUMNS[kind].map((column) => [column, cells[header.indexOf(column)] ?? ""])),
    );
    if (found.success) rows.push({ ...found.data, line });
    else {
      for (const issue of found.error.issues) {
        problems.push({ line, column: issue.path.join("."), message: issue.message });
      }
    }
  });
  if (problems.length) throw wrongFile(problems);
  return rows;
}

/** Every name of a place as the sounds shared by Hindi and English spellings. */
export const searchKeys = (names: (string | null)[]) =>
  [...new Set(names.flatMap((text) => (text ? soundsOf(text) : [])))].join(" ");
