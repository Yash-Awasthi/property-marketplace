/** The archive of pictures, sent in parts the way every other upload is. */
import type { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asAccount, type Db, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { remove, size, stores, TooLarge, withOwnCopy, writePart } from "../../files.ts";
import { change, idParam, limit, signedIn } from "../../http.ts";
import { StoreDown } from "../../object-store.ts";
import { settings } from "../../settings.ts";
import { ensureRoom } from "../../storage.ts";
import { type Problem, pictureProblems } from "./check.ts";
import { type Archive, BadArchive, FAULTS, withArchive } from "./zip.ts";

const later = (error: unknown): never => {
  if (error instanceof StoreDown) throw new AppError("TRY_LATER", { extra: { retryAfter: 60 } });
  throw error;
};

const wrong = (fault: keyof typeof FAULTS) =>
  new AppError("BAD_REQUEST", {
    fields: { archive: FAULTS[fault][0] },
    problems: { archive: { code: "wrong" } },
    extra: { reason: { en: FAULTS[fault][0], hi: FAULTS[fault][1] } },
  });

/** The pictures are matched again with each row that may still run. */
async function matchPictures(trx: Trx, id: string, archive: Archive): Promise<void> {
  // The call may have been sent twice, and the file started since.
  const job = await trx
    .selectFrom("listingImport")
    .where("id", "=", id)
    .where("state", "=", "checked")
    .select("id")
    .forUpdate()
    .executeTakeFirst();
  if (!job) throw new AppError("WRONG_STEP");
  const rows = await trx
    .selectFrom("listingImportRow")
    .where("importId", "=", id)
    .where("state", "in", ["waiting", "wrong"])
    .select(["line", "pictures", "problems", "state"])
    .execute();
  for (const row of rows) {
    const rest = (row.problems as unknown as Problem[]).filter((problem) => problem.field !== "pictures");
    const problems = [...rest, ...pictureProblems(archive, row.pictures)];
    await trx
      .updateTable("listingImportRow")
      .set({ problems: JSON.stringify(problems), state: problems.length ? "wrong" : "waiting" })
      .where("importId", "=", id)
      .where("line", "=", row.line)
      .execute();
  }
  await trx
    .updateTable("listingImport")
    .set((eb) => ({
      archiveReady: true,
      rowsWrong: eb
        .selectFrom("listingImportRow")
        .where("importId", "=", id)
        .where("state", "=", "wrong")
        .select((inner) => inner.fn.countAll<number>().as("wrong")),
    }))
    .where("id", "=", id)
    .execute();
}

async function findArchive(db: Db, personId: string, id: string) {
  const job = await asAccount(db, personId, (trx) =>
    trx
      .selectFrom("listingImport")
      .where("id", "=", id)
      .where("accountId", "=", personId)
      .select(["state", "archiveKey", "archiveBytes"])
      .executeTakeFirst(),
  );
  if (!job?.archiveKey) throw new AppError("NOT_FOUND");
  return { state: job.state, key: job.archiveKey, bytes: Number(job.archiveBytes) };
}

/** What has arrived: the store says it, or the length of the file here. */
const arrived = (key: string, total: number) =>
  stores.remote ? stores.remote.sent(key, total).catch(later) : size(key).catch(() => 0);

const nextPart = async (key: string, offset: number, total: number) =>
  stores.remote && offset < total ? { direct: await stores.remote.partAddress(key, offset, total).catch(later) } : {};

export function archiveRoutes(app: FastifyInstance) {
  const { db } = app;
  app.addContentTypeParser("application/octet-stream", (_request, payload, done) => done(null, payload));
  const active = { config: { who: "active" as const } };

  app.post("/imports/:id/archive", active, async (request) => {
    const { id } = idParam.parse(request.params);
    const { bytes } = z.object({ bytes: z.int().min(1).max(settings.imports.archiveBytes) }).parse(request.body);
    const person = signedIn(request);
    await limit(db, `import-archive:${person.id}`, 10, 86_400);
    await ensureRoom(db);
    const key = `incoming/${id}`;
    await change(request, async (trx) => {
      const job = await trx
        .updateTable("listingImport")
        .set({ archiveKey: key, archiveBytes: bytes, archiveReady: false })
        .where("id", "=", id)
        .where("accountId", "=", person.id)
        .where("state", "=", "checked")
        .returning("id")
        .executeTakeFirst();
      if (!job) throw new AppError("WRONG_STEP");
    });
    await remove(key);
    return { offset: 0 };
  });

  app.get("/uploads/import/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const { key, bytes, state } = await findArchive(db, signedIn(request).id, id);
    const offset = await arrived(key, bytes);
    return { offset, bytes, state, ...(state === "checked" ? await nextPart(key, offset, bytes) : {}) };
  });

  app.patch("/uploads/import/:id", active, async (request) => {
    const { id } = idParam.parse(request.params);
    const offset = z.coerce.number().int().min(0).parse(request.headers["upload-offset"]);
    const { key, bytes, state } = await findArchive(db, signedIn(request).id, id);
    if (state !== "checked") throw new AppError("WRONG_STEP");
    if (stores.remote) {
      // The part is in the store already. This call only says so.
      const sent = await arrived(key, bytes);
      if (sent <= offset) throw new AppError("TRY_LATER", { extra: { retryAfter: 5 } });
      return { offset: sent, ...(await nextPart(key, sent, bytes)) };
    }
    const have = await arrived(key, bytes);
    if (have !== offset) throw new AppError("UPLOAD_OFFSET", { extra: { offset: have } });
    try {
      return { offset: await writePart(key, offset, request.body as Readable, bytes) };
    } catch (error) {
      if (error instanceof TooLarge) throw new AppError("FILE_REFUSED");
      request.log.error({ err: error }, "upload not written");
      throw new AppError("TRY_LATER", { extra: { retryAfter: 60 } });
    }
  });

  app.post("/uploads/import/:id/complete", active, async (request) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    const { key, bytes, state } = await findArchive(db, person.id, id);
    if (state !== "checked") throw new AppError("WRONG_STEP");
    if (stores.remote && !(await stores.remote.finish(key, bytes).catch(later))) throw new AppError("UPLOAD_OFFSET");
    if ((await size(key).catch(() => 0)) !== bytes) throw new AppError("UPLOAD_OFFSET");
    try {
      // The copy is fetched before the transaction begins.
      await withOwnCopy(key, (path) =>
        withArchive(path, (archive) => change(request, (trx) => matchPictures(trx, id, archive))),
      );
    } catch (error) {
      if (!(error instanceof BadArchive)) throw error;
      const dropped = await asAccount(db, person.id, (trx) =>
        trx
          .updateTable("listingImport")
          .set({ archiveKey: null })
          .where("id", "=", id)
          .where("state", "=", "checked")
          .returning("id")
          .executeTakeFirst(),
      );
      if (!dropped) throw new AppError("WRONG_STEP");
      await remove(key);
      throw wrong(error.fault);
    }
    return { state: "checked" };
  });
}
