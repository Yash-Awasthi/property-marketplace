import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { reason } from "./shared.ts";

const CHECK_KIND: Record<string, string> = { rera_agent_number: "rera_agent", business_number: "business" };

async function apply(trx: Trx, accountId: string, { field, value }: { field?: string; value?: string }) {
  // The name of a deleted account stays away, and so do new checks of it.
  const account = await trx
    .selectFrom("account")
    .where("id", "=", accountId)
    .where("status", "!=", "deleted")
    .select("id")
    .forUpdate()
    .executeTakeFirst();
  if (!account) throw new AppError("WRONG_STEP");
  if (field === "name" && value) {
    await trx.updateTable("account").set({ displayName: value }).where("id", "=", accountId).execute();
    return;
  }
  const kind = CHECK_KIND[field ?? ""];
  // A request from before the field was asked for can only be refused.
  if (!kind || !value) throw new AppError("WRONG_STEP");
  // A number counts only when a reviewer has seen it on the paper, so it is a new case. One that passed keeps the
  // number that was checked.
  const old = await trx
    .selectFrom("verification")
    .where("accountId", "=", accountId)
    .where("kind", "=", kind)
    .where("result", "in", ["pending", "passed"])
    .where("revokedAt", "is", null)
    .select(["id", "result", "organisationId", "documentId"])
    .orderBy(sql`result = 'pending'`, "desc")
    .orderBy("createdAt", "desc")
    .limit(1)
    .forUpdate()
    .executeTakeFirst();
  if (!old) throw new AppError("WRONG_STEP");
  if (old.result === "pending") {
    await trx
      .updateTable("verification")
      .set({ result: "expired", note: "replaced", checkedAt: now })
      .where("id", "=", old.id)
      .execute();
  }
  await trx
    .insertInto("verification")
    .values({
      accountId,
      organisationId: old.organisationId,
      kind,
      provider: "document_review",
      documentId: old.documentId,
      reference: value,
    })
    .execute();
}

export function dataRequests(app: FastifyInstance) {
  app.post("/staff/data-requests/:id/complete", async (request) => {
    staff(request, "support");
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason, result: z.enum(["applied", "refused"]).optional() }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("dataRequest")
        .where("id", "=", id)
        .where("completedAt", "is", null)
        .select(["accountId", "kind", "details"])
        .forUpdate()
        .executeTakeFirst();
      // Copies and deletions end by themselves.
      if (!row || row.kind === "download" || row.kind === "delete") throw new AppError("WRONG_STEP");
      if (row.accountId === person.id) throw new AppError("SECOND_PERSON");
      if (row.kind === "correct") {
        if (!body.result) {
          throw new AppError("BAD_REQUEST", {
            fields: { result: "Apply the correction or refuse it" },
            problems: { result: { code: "needed" } },
          });
        }
        if (body.result === "applied") await apply(trx, row.accountId, row.details as object);
      }
      await trx
        .updateTable("dataRequest")
        .set({ completedAt: now, result: body.result, decidedBy: person.id, note: body.reason })
        .where("id", "=", id)
        .execute();
      await audit(trx, person.id, `data_request.${row.kind}`, { type: "account", id: row.accountId }, body.reason);
      await notify(trx, row.accountId, "security", "data_request_done", `data:${id}`, {
        kind: row.kind,
        result: body.result,
      });
      return { completed: true };
    });
  });
}
