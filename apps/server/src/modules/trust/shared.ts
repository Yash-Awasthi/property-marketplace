import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { same, sha256 } from "../../crypto.ts";
import type { Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";

export const numberParam = z.object({ number: z.coerce.number().int().positive() });

/** The person a decision about this complaint would affect, apart from the reporter. */
export async function affectedBy(trx: Trx, type: string, id: string | null): Promise<string | null> {
  if (!id) return null;
  if (type === "account") return id;
  if (type === "offer") {
    return (await trx.selectFrom("offer").where("id", "=", id).select("sellerId").executeTakeFirst())?.sellerId ?? null;
  }
  if (type === "media") {
    const row = await trx
      .selectFrom("media")
      .innerJoin("offer", "offer.id", "media.offerId")
      .where("media.id", "=", id)
      .select("offer.sellerId")
      .executeTakeFirst();
    return row?.sellerId ?? null;
  }
  return null;
}

export async function findOwn(trx: Trx, request: FastifyRequest, number: number, code?: string) {
  const row = await trx.selectFrom("complaint").where("number", "=", number).selectAll().executeTakeFirst();
  const person = request.person;
  const reporter =
    row && ((person && row.raisedBy === person.id) || (code && row.followHash && same(sha256(code), row.followHash)));
  const affected =
    row && person && row.resolvedAt && (await affectedBy(trx, row.subjectType, row.subjectId)) === person.id;
  if (!row || !(reporter || affected)) throw new AppError("NOT_FOUND");
  return { row, reporter: Boolean(reporter) };
}
