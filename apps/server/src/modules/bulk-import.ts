/** Many listings from one file, with the same checks as a single one. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { sha256 } from "../crypto.ts";
import { asAccount, now, sql, type Trx } from "../db.ts";
import { AppError } from "../errors.ts";
import { remove } from "../files.ts";
import { change, idParam, limit, signedIn } from "../http.ts";
import { officeFor } from "../office.ts";
import { settings, switches } from "../settings.ts";
import { archiveRoutes } from "./bulk-import/archive.ts";
import { checkLine, type Problem } from "./bulk-import/check.ts";
import { type FileFault, type Line, readFile, template } from "./bulk-import/columns.ts";
import { dayRoom } from "./bulk-import/run.ts";
import { undoImport } from "./bulk-import/undo.ts";
import { agreed, forOffice } from "./offers.ts";

export { runImports } from "./bulk-import/run.ts";

const ROLES_FOR_OFFICE = (line: Line) => forOffice(String(line.facts.sellerRole));

const FILE_FAULTS: Record<FileFault, [string, string]> = {
  empty: ["The file has no rows", "फ़ाइल में कोई पंक्ति नहीं है"],
  columns: ["Use the headings of the template", "नमूना फ़ाइल के शीर्षक ही रखें"],
  rows: [`One file holds at most ${settings.imports.rows} rows`, `एक फ़ाइल में अधिकतम ${settings.imports.rows} पंक्तियाँ`],
};

function refuseFile(fault: FileFault, names?: string[]): never {
  const [en, hi] = FILE_FAULTS[fault];
  const list = names ? `: ${names.slice(0, 5).join(", ")}` : "";
  throw new AppError("BAD_REQUEST", {
    fields: { file: en + list },
    problems: { file: { code: "wrong" } },
    extra: { reason: { en: en + list, hi: hi + list } },
  });
}

/** A file that was started and not taken back. The same words in another file count as the same file. */
async function refuseKnown(trx: Trx, accountId: string, hash: Buffer, except?: string) {
  let query = trx
    .selectFrom("listingImport")
    .where("accountId", "=", accountId)
    .where("fileHash", "=", hash)
    .where("state", "in", ["running", "done", "failed"])
    .select("id")
    .limit(1);
  if (except) query = query.where("id", "!=", except);
  const known = await query.executeTakeFirst();
  if (known) throw new AppError("FILE_KNOWN", { extra: { importId: known.id } });
}

async function ownImport(trx: Trx, accountId: string, id: string) {
  const job = await trx
    .selectFrom("listingImport")
    .where("id", "=", id)
    .where("accountId", "=", accountId)
    .selectAll()
    .forUpdate()
    .executeTakeFirst();
  if (!job) throw new AppError("NOT_FOUND");
  return job;
}

const columns = [
  "id",
  "fileName",
  "state",
  "rowsTotal",
  "rowsWrong",
  "createdAt",
  "startedAt",
  "finishedAt",
  "stoppedCode",
  "archiveReady",
] as const;

/** How many rows of each file stand where. */
const counts = sql<Record<string, number>>`coalesce((select jsonb_object_agg(state, n) from (
  select state, count(*) as n from listing_import_row r where r.import_id = listing_import.id group by state) as x), '{}')`;

export async function bulkImport(app: FastifyInstance) {
  const { db } = app;
  app.addHook("onRequest", async () => {
    if (!switches.bulkImport) throw new AppError("SWITCHED_OFF");
  });
  archiveRoutes(app);

  app.get("/imports/template", async (request, reply) => {
    signedIn(request);
    const { lang } = z.object({ lang: z.enum(["en", "hi"]).default("en") }).parse(request.query);
    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="listings-${lang}.csv"`)
      .send(template(lang));
  });

  app.get("/imports", async (request) => {
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => {
      const items = await trx
        .selectFrom("listingImport")
        .where("accountId", "=", person.id)
        .select(columns)
        .select(counts.as("counts"))
        .orderBy("createdAt", "desc")
        .limit(50)
        .execute();
      return { items, day: await dayRoom(trx, person.id), mostRows: settings.imports.rows };
    });
  });

  app.get("/imports/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => {
      const job = await trx
        .selectFrom("listingImport")
        .where("id", "=", id)
        .where("accountId", "=", person.id)
        .select(columns)
        .select(counts.as("counts"))
        .executeTakeFirst();
      if (!job) throw new AppError("NOT_FOUND");
      const rows = await trx
        .selectFrom("listingImportRow")
        .where("importId", "=", id)
        .select(["line", "state", "problems", "pictures", "offerId"])
        .select(sql<string | null>`facts -> 'property' ->> 'typedAddress'`.as("address"))
        .orderBy("line")
        .execute();
      return { ...job, rows, day: await dayRoom(trx, person.id), publicPlaceText: settings.publicPlaceText };
    });
  });

  /** The test run. It stores the file with every problem and changes nothing else. */
  app.post(
    "/imports",
    { config: { who: "active" }, bodyLimit: 3 * settings.imports.fileBytes },
    async (request, reply) => {
      const body = z
        .object({
          fileName: z.string().trim().min(1).max(200),
          file: z.string().min(1).max(settings.imports.fileBytes),
        })
        .parse(request.body);
      const person = signedIn(request);
      await limit(db, `import:${person.id}`, 30, 86_400);
      const read = readFile(body.file);
      if ("fault" in read) refuseFile(read.fault, read.names);
      const hash = sha256(body.file);
      const replaced: string[] = [];
      const saved = await change(request, async (trx) => {
        await refuseKnown(trx, person.id, hash);
        // An earlier test run of the same file is replaced by this one.
        const old = await trx
          .deleteFrom("listingImport")
          .where("accountId", "=", person.id)
          .where("fileHash", "=", hash)
          .where("state", "=", "checked")
          .returning("archiveKey")
          .execute();
        replaced.push(...old.flatMap((row) => (row.archiveKey ? [row.archiveKey] : [])));
        const seen = new Set<string>();
        const rows: (Line & { problems: Problem[] })[] = [];
        for (const line of read.lines) rows.push({ ...line, problems: await checkLine(trx, person.id, line, seen) });
        const wrong = rows.filter((row) => row.problems.length).length;
        const { id } = await trx
          .insertInto("listingImport")
          .values({
            accountId: person.id,
            organisationId: read.lines.some(ROLES_FOR_OFFICE) ? await officeFor(trx, "list") : null,
            fileName: body.fileName,
            fileHash: hash,
            rowsTotal: rows.length,
            rowsWrong: wrong,
          })
          .returning("id")
          .executeTakeFirstOrThrow();
        await trx
          .insertInto("listingImportRow")
          .values(
            rows.map((row) => ({
              importId: id,
              line: row.line,
              facts: JSON.stringify(row.facts),
              problems: JSON.stringify(row.problems),
              pictures: row.pictures,
              state: row.problems.length ? "wrong" : "waiting",
            })),
          )
          .execute();
        return { id, rowsTotal: rows.length, rowsWrong: wrong };
      });
      for (const key of replaced) await remove(key);
      return reply.status(201).send(saved);
    },
  );

  app.post("/imports/:id/start", { config: { who: "active" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    const { publicPlace, send } = z
      .object({ publicPlace: z.string().max(20).optional(), send: z.boolean().default(false) })
      .parse(request.body);
    agreed(publicPlace);
    return change(request, async (trx, person) => {
      const job = await ownImport(trx, person.id, id);
      if (job.state !== "checked") throw new AppError("WRONG_STEP");
      await refuseKnown(trx, person.id, job.fileHash, id);
      if (job.organisationId && (await officeFor(trx, "list")) !== job.organisationId) {
        throw new AppError("OFFICE_RIGHT");
      }
      const waiting = await trx
        .selectFrom("listingImportRow")
        .where("importId", "=", id)
        .where("state", "=", "waiting")
        .select("pictures")
        .execute();
      if (!waiting.length) throw new AppError("WRONG_STEP");
      if (!job.archiveReady && waiting.some((row) => row.pictures.length)) {
        throw new AppError("BAD_REQUEST", {
          fields: { archive: "Send the archive with the pictures first" },
          problems: { archive: { code: "needed" } },
        });
      }
      if (!(await dayRoom(trx, person.id)).left) throw new AppError("DAY_FULL");
      await sql`update listing_import_row set facts = facts || jsonb_build_object('publicPlace', ${publicPlace}::text, 'send', ${send}::boolean)
        where import_id = ${id}`.execute(trx);
      await trx.updateTable("listingImport").set({ state: "running", startedAt: now }).where("id", "=", id).execute();
      return { state: "running" };
    });
  });

  /** The seller's answer to the possible matches of one row. The row then runs like any other. */
  app.post("/imports/:id/rows/:line/match", { config: { who: "active" } }, async (request) => {
    const { id, line } = z.object({ id: z.uuid(), line: z.coerce.number().int().positive() }).parse(request.params);
    const body = z
      .discriminatedUnion("answer", [
        z.object({ answer: z.literal("same"), propertyId: z.uuid() }),
        z.object({ answer: z.literal("different") }),
      ])
      .parse(request.body);
    return change(request, async (trx, person) => {
      const job = await ownImport(trx, person.id, id);
      if (job.state !== "running" && job.state !== "done") throw new AppError("WRONG_STEP");
      const row = await trx
        .selectFrom("listingImportRow")
        .where("importId", "=", id)
        .where("line", "=", line)
        .where("state", "=", "match")
        .select("problems")
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      const offered = (row.problems as unknown as { candidates?: { id: string }[] }[])[0]?.candidates ?? [];
      if (body.answer === "same" && !offered.some((candidate) => candidate.id === body.propertyId)) {
        throw new AppError("NOT_FOUND");
      }
      const answer = body.answer === "same" ? { propertyId: body.propertyId } : { different: true };
      await sql`update listing_import_row
        set state = 'waiting', problems = '[]', facts = facts || ${JSON.stringify(answer)}::jsonb
        where import_id = ${id} and line = ${line}`.execute(trx);
      await trx.updateTable("listingImport").set({ state: "running" }).where("id", "=", id).execute();
      return { state: "waiting" };
    });
  });

  app.post("/imports/:id/undo", { config: { who: "restricted" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    let done: Awaited<ReturnType<typeof undoImport>> | undefined;
    await change(request, async (trx, person) => {
      done = await undoImport(trx, person, id);
    });
    for (const work of done?.files ?? []) await work();
    if (done?.archiveKey) await remove(done.archiveKey);
    return { state: "undone" };
  });
}
