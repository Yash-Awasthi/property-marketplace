import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { keyedHash, same } from "../../crypto.ts";
import { collect } from "../../data-copy.ts";
import { asAccount, now } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { openSealed } from "../../files.ts";
import { idParam, signedIn } from "../../http.ts";
import { recordSecurity } from "../../security.ts";

const LINK_SECONDS = 300;
const signature = (id: string, accountId: string, expires: number) => keyedHash(`copy:${id}:${accountId}:${expires}`);

/** A banned person may read their requests and their copy too. */
const config = { who: "appeal" } as const;

export function dataExport(app: FastifyInstance) {
  const { db } = app;

  /** The quick copy. The full one is asked for as a data request. */
  app.get("/me/data", async (request) => {
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => {
      await recordSecurity(trx, request, "data_downloaded", person.id);
      return collect(trx, person.id, false);
    });
  });

  app.get("/me/data-requests", { config }, async (request) => {
    const person = signedIn(request);
    const rows = await db
      .selectFrom("dataRequest")
      .where("accountId", "=", person.id)
      .select([
        "id",
        "kind",
        "details",
        "createdAt",
        "dueAt",
        "completedAt",
        "result",
        "note",
        "fileReadyAt",
        "fileEndsAt",
        "leftOut",
        "fileKey",
      ])
      .orderBy("createdAt", "desc")
      .limit(50)
      .execute();
    return {
      items: rows.map(({ details, fileKey, ...row }) => ({
        ...row,
        ...(details as { text?: string; field?: string; value?: string }),
        ready: Boolean(fileKey && row.fileEndsAt && new Date(row.fileEndsAt) > new Date()),
      })),
    };
  });

  const copyOf = async (request: FastifyRequest, accountId: string) => {
    const { id } = idParam.parse(request.params);
    const row = await db
      .selectFrom("dataRequest")
      .where("id", "=", id)
      .where("accountId", "=", accountId)
      .where("fileKey", "is not", null)
      .where("fileEndsAt", ">", now)
      .select("fileKey")
      .executeTakeFirst();
    if (!row) throw new AppError("NOT_FOUND");
    return { id, key: row.fileKey! };
  };

  app.get("/me/data-requests/:id/link", { config }, async (request) => {
    const person = signedIn(request);
    const { id } = await copyOf(request, person.id);
    await recordSecurity(db, request, "data_downloaded", person.id);
    const expires = Math.floor(Date.now() / 1000) + LINK_SECONDS;
    const sign = signature(id, person.id, expires).toString("base64url");
    return { url: `/v1/me/data-requests/${id}/file?expires=${expires}&sign=${sign}`, seconds: LINK_SECONDS };
  });

  app.get("/me/data-requests/:id/file", { config }, async (request, reply) => {
    const person = signedIn(request);
    const { id, key } = await copyOf(request, person.id);
    const { expires, sign } = z
      .object({ expires: z.coerce.number().int(), sign: z.string().max(60) })
      .parse(request.query);
    if (expires < Date.now() / 1000 || !same(Buffer.from(sign, "base64url"), signature(id, person.id, expires))) {
      throw new AppError("NOT_FOUND");
    }
    return reply
      .header("content-type", "application/json; charset=utf-8")
      .header("content-disposition", 'attachment; filename="my-data.json"')
      .send(await openSealed(key));
  });
}
