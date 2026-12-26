import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { bySystem } from "../../acting.ts";
import { same, sha256 } from "../../crypto.ts";
import { sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import type { Person } from "../../http.ts";
import { refuseOwnCase } from "../staff.ts";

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
  return [];
}

/** Staff decide no report that they made, or that is about themselves, a chat of theirs or a property they sell. */
export async function refuseOwnReport(
  trx: Trx,
  person: Person,
  row: { raisedBy: string | null; subjectType: string; subjectId: string | null; conversationId: string | null },
) {
  const { rows } = await sql<{ id: string }>`select id from members_of(${row.conversationId}::uuid) as m(id)`.execute(
    trx,
  );
  const sides = [row.raisedBy, ...rows.map(({ id }) => id), ...(await affectedBy(trx, row.subjectType, row.subjectId))];
  if (sides.includes(person.id)) throw new AppError("NOT_ALLOWED");
  if (row.subjectType === "property" && row.subjectId) await refuseOwnCase(trx, person, null, row.subjectId);
}

/** Cases that are themselves a second look, or lead to one. They have no report to appeal. */
export const APPEALS = ["account", "removal", "decision"];

/** Taken before any report about the subject is locked, so two changes cannot wait for each other. */
export const lockSubject = (trx: Trx, subjectId: string | null) =>
  subjectId ? sql`select pg_advisory_xact_lock(hashtext(${subjectId}))`.execute(trx) : undefined;

/** The open reports about one thing are one group. Its head is the one that is due first. */
export const regroup = bySystem(groupAgain);
async function groupAgain(trx: Trx, type: string, subjectId: string | null) {
  if (!subjectId) return;
  await sql`
    with waiting as (
      select id, first_value(id) over (order by resolve_by, number) as head from complaint
      where subject_type = ${type} and subject_id = ${subjectId} and resolved_at is null
    )
    update complaint c set group_id = nullif(w.head, c.id) from waiting w
    where c.id = w.id and c.group_id is distinct from nullif(w.head, c.id)`.execute(trx);
}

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
