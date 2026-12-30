import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { bySystem } from "../../acting.ts";
import { same, sha256 } from "../../crypto.ts";
import type { Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";

export const numberParam = z.object({ number: z.coerce.number().int().positive() });

/** The people a decision about this complaint would affect, apart from the reporter. */
export async function affectedBy(trx: Trx, type: string, id: string | null): Promise<string[]> {
  if (!id) return [];
  if (type === "account") return [id];
  if (type === "offer") {
    const row = await trx.selectFrom("offer").where("id", "=", id).select("sellerId").executeTakeFirst();
    return row ? [row.sellerId] : [];
  }
  if (type === "media") {
    const row = await trx
      .selectFrom("media")
      .innerJoin("offer", "offer.id", "media.offerId")
      .where("media.id", "=", id)
      .select("offer.sellerId")
      .executeTakeFirst();
    return row ? [row.sellerId] : [];
  }
  if (type === "review") {
    // The writer of the review, and the seller who may have replied to it.
    const row = await trx
      .selectFrom("review")
      .where("id", "=", id)
      .select(["authorId", "subjectId"])
      .executeTakeFirst();
    return row ? [row.authorId, row.subjectId] : [];
  }
  if (type === "locality_review") {
    const row = await trx.selectFrom("localityReview").where("id", "=", id).select("authorId").executeTakeFirst();
    return row ? [row.authorId] : [];
  }
  if (type === "business") {
    const row = await trx.selectFrom("business").where("id", "=", id).select("accountId").executeTakeFirst();
    return row ? [row.accountId] : [];
  }
  return [];
}

/** Cases that are themselves a second look, or lead to one. They have no report to appeal. */
export const APPEALS = ["account", "removal", "decision"];

export const findOwn = bySystem(findWithProof);
async function findWithProof(trx: Trx, request: FastifyRequest, number: number, code?: string) {
  const row = await trx.selectFrom("complaint").where("number", "=", number).selectAll().executeTakeFirst();
  const person = request.person;
  const reporter =
    row && ((person && row.raisedBy === person.id) || (code && row.followHash && same(sha256(code), row.followHash)));
  const affected =
    row && person && row.resolvedAt && (await affectedBy(trx, row.subjectType, row.subjectId)).includes(person.id);
  if (!row || !(reporter || affected)) throw new AppError("NOT_FOUND");
  // Only the side that the outcome went against may appeal, so the other cannot use up the one appeal.
  const against = Boolean(row.outcome === "upheld" ? affected : reporter);
  return { row, reporter: Boolean(reporter), against };
}
