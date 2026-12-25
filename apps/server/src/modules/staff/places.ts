import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { lock, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, type Person, staff } from "../../http.ts";
import { soundKey } from "../../names.ts";
import {
  type LandmarkRow,
  type LocalityRow,
  type Problem,
  readPlaces,
  searchKeys,
  wrongFile,
} from "../../place-file.ts";
import { forgetNames } from "../search.ts";
import { reason } from "./shared.ts";

type Kind = "locality" | "landmark";
type Place = Omit<LocalityRow, "line" | "oldCode" | "radiusKm" | "latitude" | "longitude"> & {
  latitude: number | null;
  longitude: number | null;
  radiusKm: number;
  searchKeys: string;
  provisional: boolean;
};
type Existing = Place & { id: string; used: boolean };
type Landmark = Omit<LandmarkRow, "line">;
type Named = { code?: string; nameEn: string };

interface Differences<T> {
  added: T[];
  changed: { id: string; before: T; after: T }[];
  same: number;
  /** A new place that sounds like one already there. */
  similar: { line: number; code: string; nameEn: string; existing: string }[];
  codes: { old: string; new: string }[];
  /** Two properties whose keys would be one after a code is replaced. */
  clashes: { key: string; propertyId: string; otherId: string }[];
  problems: Problem[];
}

const RANK = { locality: 0, city: 1, district: 2, state: 3 };
const FIELDS = [
  "code",
  "kind",
  "state",
  "district",
  "tehsil",
  "nameEn",
  "nameHi",
  "aliases",
  "latitude",
  "longitude",
  "radiusKm",
  "pinCodes",
  "parent",
  "searchKeys",
  "provisional",
] as const;
const differs = <T>(a: T, b: T, fields: readonly (keyof T)[]) =>
  fields.some((field) => JSON.stringify(a[field]) !== JSON.stringify(b[field]));

async function compareLocalities(trx: Trx, rows: LocalityRow[]): Promise<Differences<Place>> {
  const codes = rows.flatMap((row) => [row.code, row.oldCode, row.parent].filter((code): code is string => !!code));
  const states = [...new Set(rows.map((row) => row.state))];
  const { rows: found } = await sql<Existing>`
    select l.id, l.official_code as code, l.kind, l.state_code as state, l.district, l.tehsil, l.name_en, l.name_hi,
      l.aliases, l.latitude, l.longitude, l.radius_km, l.pin_codes, p.official_code as parent, l.search_keys,
      l.provisional, exists (select 1 from property where locality_id = l.id) as used
    from locality l left join locality p on p.id = l.parent_id
    where l.state_code = any(${states}::text[]) or l.official_code = any(${codes}::text[])`.execute(trx);
  const byCode = new Map(found.map((place) => [place.code, place]));
  const result: Differences<Place> = {
    added: [],
    changed: [],
    same: 0,
    similar: [],
    codes: [],
    clashes: [],
    problems: [],
  };
  const problem = (row: LocalityRow, column: string, message: string) =>
    result.problems.push({ line: row.line, column, message });

  const inFile = new Set<string>();
  const replaced = new Map<string, string>();
  for (const row of rows) {
    if (inFile.has(row.code)) problem(row, "code", "This code is twice in the file");
    inFile.add(row.code);
    if (!row.oldCode || row.oldCode === row.code || !byCode.has(row.oldCode)) continue;
    if (replaced.has(row.oldCode)) problem(row, "old_code", "This old code is twice in the file");
    else if (byCode.has(row.code)) problem(row, "code", "Another place already has this code");
    else if (!byCode.get(row.oldCode)!.provisional) problem(row, "old_code", "Only a provisional code is replaced");
    else replaced.set(row.oldCode, row.code);
  }
  const rename = (code: string | null) => (code && replaced.get(code)) || code;
  const kinds = new Map<string, { kind: Place["kind"]; state: string }>(
    found.map((place) => [rename(place.code)!, place]),
  );
  for (const row of rows) kinds.set(row.code, row);

  const sounds = (place: Pick<Place, "state" | "district" | "kind" | "nameEn">) =>
    [place.state, soundKey(place.district), place.kind, soundKey(place.nameEn)].join("|");
  const bySound = new Map(found.map((place) => [sounds(place), place.code]));
  for (const row of rows) {
    const { line, oldCode, ...given } = row;
    if (replaced.has(row.code)) problem(row, "code", "This code is being replaced by another row");
    const old = (oldCode && byCode.get(oldCode)) || byCode.get(row.code);
    if (oldCode && !old) problem(row, "old_code", "No place has this old code");
    if (old?.used && old.state !== row.state) problem(row, "state", "Properties use this place in another state");
    const nameHi = row.nameHi ?? old?.nameHi ?? null;
    const aliases = row.aliases.length ? row.aliases : (old?.aliases ?? []);
    const after: Place = {
      ...given,
      tehsil: row.tehsil ?? old?.tehsil ?? null,
      nameHi,
      aliases,
      radiusKm: row.radiusKm ?? old?.radiusKm ?? 3,
      pinCodes: row.pinCodes.length ? row.pinCodes : (old?.pinCodes ?? []),
      parent: row.parent ?? rename(old?.parent ?? null),
      searchKeys: searchKeys([row.nameEn, nameHi, ...aliases]),
      provisional: row.code.startsWith("provisional-"),
    };
    if (row.parent) {
      const parent = kinds.get(row.parent);
      if (!parent) problem(row, "parent", "No place has this code");
      else if (RANK[parent.kind] <= RANK[row.kind]) problem(row, "parent", "A place lies only inside a larger one");
      else if (parent.state !== row.state) problem(row, "parent", "The larger place is in another state");
    }
    if (old) {
      const { id, used: _, ...before } = old;
      if (differs(before, after, FIELDS)) result.changed.push({ id, before, after });
      else result.same++;
    } else {
      const twin = bySound.get(sounds(after));
      if (twin) result.similar.push({ line, code: row.code, nameEn: row.nameEn, existing: twin });
      else bySound.set(sounds(after), row.code);
      result.added.push(after);
    }
  }
  result.codes = [...replaced].map(([old, code]) => ({ old, new: code }));
  if (result.codes.length) result.clashes = await keyClashes(trx, result.codes);
  return result;
}

/** The code is the second part of these keys, so a new code makes new keys. */
const pairsOf = (codes: { old: string; new: string }[]) =>
  sql`jsonb_to_recordset(${JSON.stringify(codes)}::jsonb) as c(old text, new text)`;
const newKey = sql`i.kind || '|' || c.new || substring(i.key from length(i.kind || '|' || c.old) + 1)`;
const holdsCode = sql`i.kind in ('khasra', 'unit', 'municipal') and split_part(i.key, '|', 2) = c.old`;

async function keyClashes(trx: Trx, codes: { old: string; new: string }[]) {
  const { rows } = await sql<{ key: string; propertyId: string; otherId: string }>`
    select i.key, i.property_id, o.property_id as other_id from property_identity i
    join ${pairsOf(codes)} on ${holdsCode}
    join property_identity o on o.key = ${newKey}
    where o.property_id <> i.property_id order by i.key`.execute(trx);
  return rows;
}

async function compareLandmarks(trx: Trx, rows: LandmarkRow[]): Promise<Differences<Landmark>> {
  const names = rows.map((row) => row.nameEn.toLowerCase());
  const found = await trx
    .selectFrom("place")
    .where(sql<boolean>`lower(name_en) = any(${names}::text[])`)
    .select(["id", "kind", "nameEn", "nameHi", "latitude", "longitude", "source", "licence", "seenOn"])
    .execute();
  const result: Differences<Landmark> = {
    added: [],
    changed: [],
    same: 0,
    similar: [],
    codes: [],
    clashes: [],
    problems: [],
  };
  const keyOf = (row: { kind: string; nameEn: string }) => `${row.kind}|${row.nameEn.toLowerCase()}`;
  const byName = Map.groupBy(found, keyOf);
  const taken = new Set<string>();
  for (const { line, ...after } of rows) {
    const near = (other: { latitude: number; longitude: number }) =>
      Math.abs(other.latitude - after.latitude) < 0.01 && Math.abs(other.longitude - after.longitude) < 0.01;
    const old = byName.get(keyOf(after))?.find(near);
    const spot = `${keyOf(after)}|${after.latitude}|${after.longitude}`;
    if (taken.has(spot) || (old && taken.has(old.id))) {
      result.problems.push({ line, column: "name_en", message: "This landmark is twice in the file" });
    }
    taken.add(spot);
    if (!old) {
      result.added.push(after);
      continue;
    }
    taken.add(old.id);
    const { id, ...before } = old as Landmark & { id: string };
    // A file without these columns leaves what is known.
    const next = { ...after, licence: after.licence ?? before.licence, seenOn: after.seenOn ?? before.seenOn };
    if (differs(before, next, ["nameEn", "nameHi", "latitude", "longitude", "source", "licence", "seenOn"])) {
      result.changed.push({ id, before, after: next });
    } else result.same++;
  }
  return result;
}

const compare = (trx: Trx, kind: Kind, rows: unknown): Promise<Differences<Place> | Differences<Landmark>> =>
  kind === "locality" ? compareLocalities(trx, rows as LocalityRow[]) : compareLandmarks(trx, rows as LandmarkRow[]);

const records = (rows: unknown[]) => sql`jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(
  id uuid, "code" text, "kind" text, "state" text, "district" text, "tehsil" text, "nameEn" text, "nameHi" text,
  "aliases" text[], "latitude" float8, "longitude" float8, "radiusKm" numeric, "pinCodes" text[], "parent" text,
  "searchKeys" text, "provisional" boolean, "source" text, "licence" text, "seenOn" date)`;

/** The values of changed places, as they should now be. */
async function writeLocalities(trx: Trx, rows: (Place & { id: string })[]) {
  await sql`update locality l set official_code = r."code", kind = r."kind", state_code = r."state",
    district = r."district", tehsil = r."tehsil", name_en = r."nameEn", name_hi = r."nameHi", aliases = r."aliases",
    latitude = r."latitude", longitude = r."longitude", radius_km = r."radiusKm", pin_codes = r."pinCodes",
    search_keys = r."searchKeys", provisional = r."provisional"
    from ${records(rows)} where l.id = r.id`.execute(trx);
}

/** After all codes are in place, because a parent is named by its code. */
const writeParents = (trx: Trx, rows: Place[]) =>
  sql`update locality l set parent_id = (select p.id from locality p where p.official_code = r."parent")
    from ${records(rows)} where l.official_code = r."code"`.execute(trx);

async function addLocalities(trx: Trx, found: Differences<Place>, importId: number) {
  const changed = found.changed.map(({ id, after }) => ({ ...after, id }));
  await writeLocalities(trx, changed);
  await sql`insert into locality (official_code, kind, state_code, district, tehsil, name_en, name_hi, aliases,
      latitude, longitude, radius_km, pin_codes, search_keys, provisional, import_id)
    select r."code", r."kind", r."state", r."district", r."tehsil", r."nameEn", r."nameHi", r."aliases",
      r."latitude", r."longitude", r."radiusKm", r."pinCodes", r."searchKeys", r."provisional", ${importId}
    from ${records(found.added)}`.execute(trx);
  await writeParents(trx, [...found.added, ...changed]);
  if (found.codes.length) {
    // A clashing key stays as it was: the two properties are probably one, and a person looks.
    await sql`update property_identity i set key = ${newKey} from ${pairsOf(found.codes)}
      where ${holdsCode} and not exists (select 1 from property_identity o where o.key = ${newKey})`.execute(trx);
  }
}

async function writeLandmarks(trx: Trx, rows: (Landmark & { id: string })[]) {
  await sql`update place p set name_en = r."nameEn", name_hi = r."nameHi", latitude = r."latitude",
    longitude = r."longitude", source = r."source", licence = r."licence",
    seen_on = r."seenOn" from ${records(rows)} where p.id = r.id`.execute(trx);
}

async function addLandmarks(trx: Trx, found: Differences<Landmark>, importId: number) {
  await writeLandmarks(
    trx,
    found.changed.map(({ id, after }) => ({ ...after, id })),
  );
  await sql`insert into place (kind, name_en, name_hi, latitude, longitude, source, licence, seen_on, import_id)
    select r."kind", r."nameEn", r."nameHi", r."latitude", r."longitude", r."source", r."licence", r."seenOn",
      ${importId}
    from ${records(found.added)}`.execute(trx);
}

async function takeBack(trx: Trx, row: { id: number; kind: string; appliedAt: Date; differences: unknown }) {
  const { changed } = row.differences as Differences<Place> | Differences<Landmark>;
  const ids = changed.map((item) => item.id);
  const { rows: later } = await sql`select 1 from place_import n, jsonb_array_elements(n.differences -> 'changed') c
    where n.kind = ${row.kind} and n.id <> ${row.id} and n.undone_at is null and n.applied_at > ${row.appliedAt}
      and c ->> 'id' = any(${ids}::text[]) limit 1`.execute(trx);
  if (later.length) throw new AppError("WRONG_STEP", { extra: { because: "changed_later" } });
  const restored = changed.map(({ id, before }) => ({ ...before, id }));
  if (row.kind === "landmark") {
    await writeLandmarks(trx, restored as (Landmark & { id: string })[]);
    await trx.deleteFrom("place").where("importId", "=", row.id).execute();
    return;
  }
  const { rows: used } = await sql`
    with mine as (select id from locality where import_id = ${row.id} or id = any(${ids}::uuid[]))
    select 1 from property where locality_id in (select id from mine)
    union all select 1 from locality_price where locality_id in (select id from mine)
    union all select 1 from locality where parent_id in (select id from locality where import_id = ${row.id})
      and import_id is distinct from ${row.id} and id <> all(${ids}::uuid[])
    limit 1`.execute(trx);
  if (used.length) throw new AppError("WRONG_STEP", { extra: { because: "in_use" } });
  const places = restored as (Place & { id: string })[];
  await writeLocalities(trx, places);
  await writeParents(trx, places);
  await trx.deleteFrom("locality").where("importId", "=", row.id).execute();
}

const SHOWN = 200;
const shown = <T extends Named>(found: Differences<T>) => ({
  counts: { added: found.added.length, changed: found.changed.length, same: found.same },
  added: found.added.slice(0, SHOWN).map(({ code, nameEn }) => ({ code, nameEn })),
  changed: found.changed.slice(0, SHOWN),
  similar: found.similar.slice(0, SHOWN),
  codes: found.codes.length,
  clashes: found.clashes.slice(0, SHOWN),
});

/** What is kept of a test run: every change, for taking it back, and the start of the other lists. */
const stored = <T extends Named>(found: Differences<T>) =>
  JSON.stringify({ ...shown(found), changed: found.changed, codes: found.codes });

/** A country's worth of places takes longer than one page does. */
const patient = (trx: Trx) => sql`select set_config('statement_timeout', '120s', true)`.execute(trx);

const record = (trx: Trx, person: Person, action: string, why: string, id: number, more: object = {}) =>
  audit(trx, person.id, action, { type: "place_import", id: null }, why, { number: id, ...more });

/** Only an administrator may send a file this large. */
const adminOnly = async (request: FastifyRequest) => {
  staff(request, "admin");
};

const importId = z.object({ id: z.coerce.number().int().positive() });

export function places(app: FastifyInstance) {
  const { db } = app;

  /** The test run: nothing is added until another administrator approves. */
  app.post("/staff/place-imports", { bodyLimit: 8 * 1024 * 1024, onRequest: adminOnly }, async (request, reply) => {
    staff(request, "admin");
    const body = z
      .object({
        kind: z.enum(["locality", "landmark"]),
        fileName: z.string().trim().min(1).max(200),
        file: z.string().min(1),
        reason,
      })
      .parse(request.body);
    const rows = body.kind === "locality" ? readPlaces("locality", body.file) : readPlaces("landmark", body.file);
    const saved = await change(request, async (trx, person) => {
      await patient(trx);
      const found = await compare(trx, body.kind, rows);
      if (found.problems.length) throw wrongFile(found.problems);
      const { id } = await trx
        .insertInto("placeImport")
        .values({
          kind: body.kind,
          fileName: body.fileName,
          rows: JSON.stringify(rows),
          differences: stored<Named>(found),
          requestedBy: person.id,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      await record(trx, person, "places.propose", body.reason, id, { file: body.fileName });
      return { id, ...shown<Named>(found) };
    });
    return reply.status(201).send(saved);
  });

  app.get("/staff/place-imports", async (request) => {
    staff(request, "admin");
    const items = await db
      .selectFrom("placeImport")
      .select([
        "id",
        "kind",
        "fileName",
        "requestedBy",
        "approvedBy",
        "createdAt",
        "appliedAt",
        "refusedAt",
        "undoneAt",
      ])
      .select(sql<unknown>`differences -> 'counts'`.as("counts"))
      .orderBy("id", "desc")
      .limit(100)
      .execute();
    return { items };
  });

  app.get("/staff/place-imports/:id", async (request) => {
    staff(request, "admin");
    const { id } = importId.parse(request.params);
    const row = await db.selectFrom("placeImport").where("id", "=", id).selectAll().executeTakeFirst();
    if (!row) throw new AppError("NOT_FOUND");
    const { rows: _, differences, ...item } = row;
    const all = differences as { changed: unknown[]; codes: unknown[] };
    return { ...item, differences: { ...all, changed: all.changed.slice(0, SHOWN), codes: all.codes.length } };
  });

  /** Another administrator approves. The one who asked may only take it back. */
  app.post("/staff/place-imports/:id", async (request) => {
    staff(request, "admin");
    const { id } = importId.parse(request.params);
    const body = z.object({ decision: z.enum(["approved", "refused"]), reason }).parse(request.body);
    const answer = await change(request, async (trx, person) => {
      await patient(trx);
      // One file at a time, so that each is compared with what the one before left.
      await lock(trx, "place-import");
      const row = await trx
        .selectFrom("placeImport")
        .where("id", "=", id)
        .where("appliedAt", "is", null)
        .where("refusedAt", "is", null)
        .selectAll()
        .forUpdate()
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      if (body.decision === "refused") {
        await trx.updateTable("placeImport").set({ refusedAt: now }).where("id", "=", id).execute();
        await record(trx, person, "places.refuse", body.reason, id);
        return { decision: body.decision };
      }
      if (row.requestedBy === person.id) throw new AppError("SECOND_PERSON");
      const found = await compare(trx, row.kind as Kind, row.rows);
      if (found.problems.length) throw wrongFile(found.problems);
      if (row.kind === "locality") await addLocalities(trx, found as Differences<Place>, id);
      else await addLandmarks(trx, found as Differences<Landmark>, id);
      await trx
        .updateTable("placeImport")
        .set({ approvedBy: person.id, appliedAt: now, differences: stored<Named>(found) })
        .where("id", "=", id)
        .execute();
      await record(trx, person, "places.apply", body.reason, id, { requestedBy: row.requestedBy });
      return { decision: body.decision, counts: shown<Named>(found).counts, clashes: found.clashes.length };
    });
    forgetNames();
    return answer;
  });

  app.post("/staff/place-imports/:id/undo", async (request) => {
    staff(request, "admin");
    const { id } = importId.parse(request.params);
    const body = z.object({ reason }).parse(request.body);
    const answer = await change(request, async (trx, person) => {
      await patient(trx);
      await lock(trx, "place-import");
      const row = await trx
        .selectFrom("placeImport")
        .where("id", "=", id)
        .where("appliedAt", "is not", null)
        .where("undoneAt", "is", null)
        .select(["id", "kind", "appliedAt", "differences"])
        .forUpdate()
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await takeBack(trx, { ...row, appliedAt: row.appliedAt as unknown as Date });
      await trx.updateTable("placeImport").set({ undoneAt: now }).where("id", "=", id).execute();
      await record(trx, person, "places.undo", body.reason, id);
      return { undone: true };
    });
    forgetNames();
    return answer;
  });
}
