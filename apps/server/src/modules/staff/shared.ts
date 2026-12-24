import { z } from "zod";
import { sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import type { Person } from "../../http.ts";
import { settings } from "../../settings.ts";

export const reason = z.string().trim().min(5).max(1000);
export const verdict = z.object({ result: z.enum(["passed", "failed"]), reason });

/** Staff may not decide about themselves or a property they sell. */
export async function refuseOwnCase(trx: Trx, person: Person, accountId: string | null, propertyId?: string) {
  if (accountId === person.id) throw new AppError("NOT_ALLOWED");
  if (!propertyId) return;
  const own = await trx
    .selectFrom("offer")
    .where("propertyId", "=", propertyId)
    .where("sellerId", "=", person.id)
    .select("id")
    .limit(1)
    .executeTakeFirst();
  if (own) throw new AppError("NOT_ALLOWED");
}

export const askSecondPerson = (trx: Trx, person: Person, action: string, type: string, id: string, why: string) =>
  trx
    .insertInto("staffApproval")
    .values({ action, subjectType: type, subjectId: id, requestedBy: person.id, reason: why })
    .returning(["id", "action", "createdAt"])
    .executeTakeFirstOrThrow();

/** The paper has done its work. It is deleted later, unless a case holds it. */
export const keepUntil = (trx: Trx, documentId: string) =>
  sql`select set_document_end(${documentId}::uuid, ${settings.documentKeepDays}::int)`.execute(trx);
