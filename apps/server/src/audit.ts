import type { Trx } from "./db.ts";

export const audit = (
  trx: Trx,
  actorId: string | null,
  action: string,
  subject: { type: string; id: string | null },
  reason: string | null,
  details: Record<string, unknown> = {},
) =>
  trx
    .insertInto("auditEvent")
    .values({
      actorId,
      action,
      subjectType: subject.type,
      subjectId: subject.id,
      reason,
      details: JSON.stringify(details),
    })
    .execute();
