import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { remove } from "../../files.ts";
import { change, idParam, type Person, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { evaluateOffer, evaluateSeller } from "../../publishing.ts";
import { provenByPaper, unproveByPaper } from "../offers.ts";
import { keepUntil, reason, refuseClaimed, refuseOwnCase, verdict } from "./shared.ts";

/** A decision is about the file the reviewer saw. */
export function sameFile(current: string | null, seen: string | undefined) {
  if (seen && seen !== current) throw new AppError("PAPER_CHANGED");
}

const load = (trx: Trx, id: string) =>
  trx
    .selectFrom("offerPaper")
    .innerJoin("offer", "offer.id", "offerPaper.offerId")
    .where("offerPaper.id", "=", id)
    .select([
      "offer.sellerId",
      "offer.propertyId",
      "offerPaper.documentId",
      "offerPaper.result",
      "offerPaper.offerId",
      "offerPaper.kind",
    ]);

/** The cases that a refused file would decide belong to whoever holds them. */
async function refuseHeld(trx: Trx, person: Person, documentId: string) {
  const { rows } = await sql<{ queue: string; id: string }>`
    select 'verifications' as queue, id from verification where document_id = ${documentId} and result = 'pending'
    union all select 'authority', id from authority where document_id = ${documentId} and result = 'pending'
    union all select 'papers', id from offer_paper where document_id = ${documentId} and result = 'pending'`.execute(
    trx,
  );
  for (const { queue, id } of rows) await refuseClaimed(trx, person, queue, id);
}

/** Everything that still waits on a refused file fails with it. */
async function failWaiting(trx: Trx, documentId: string, staffId: string, why: string) {
  const offers = await trx
    .updateTable("authority")
    .set({ result: "failed", note: why, checkedBy: staffId, checkedAt: now, reviewedDocumentId: documentId })
    .where("documentId", "=", documentId)
    .where("result", "=", "pending")
    .returning("offerId")
    .execute();
  await trx
    .updateTable("offerPaper")
    .set({ result: "failed", note: why, decidedBy: staffId, decidedAt: now, reviewedDocumentId: documentId })
    .where("documentId", "=", documentId)
    .where("result", "=", "pending")
    .execute();
  const checks = await trx
    .updateTable("verification")
    .set({ result: "failed", note: why, checkedBy: staffId, checkedAt: now, reviewedDocumentId: documentId })
    .where("documentId", "=", documentId)
    .where("result", "=", "pending")
    .returning("accountId")
    .execute();
  for (const sellerId of new Set(checks.map((row) => row.accountId))) await evaluateSeller(trx, sellerId);
  for (const offerId of new Set(offers.map((row) => row.offerId))) await evaluateOffer(trx, offerId);
}

export function papers(app: FastifyInstance) {
  app.post("/staff/papers/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict.extend({ documentId: z.uuid().optional() }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await load(trx, id).forUpdate("offerPaper").executeTakeFirst();
      if (row?.result !== "pending") throw new AppError("WRONG_STEP");
      await refuseOwnCase(trx, person, row.sellerId, row.propertyId);
      sameFile(row.documentId, body.documentId);
      const saved = await trx
        .updateTable("offerPaper")
        .set({
          result: body.result,
          note: body.reason,
          decidedBy: person.id,
          decidedAt: now,
          reviewedDocumentId: row.documentId,
        })
        .where("id", "=", id)
        .returning(["id", "kind", "result"])
        .executeTakeFirstOrThrow();
      // It can name a buyer, so of a deal only the result is kept.
      const deal = saved.kind === "deal";
      await keepUntil(trx, row.documentId, deal ? 0 : undefined);
      if (deal) {
        if (body.result === "passed") await provenByPaper(trx, row.offerId);
        await notify(trx, row.sellerId, "offers", `deal_paper_${body.result}`, `paper:${id}`, {
          offerId: row.offerId,
          reason: body.reason,
        });
      }
      await audit(trx, person.id, `paper.${body.result}`, { type: "paper", id }, body.reason);
      return saved;
    });
  });

  app.post("/staff/papers/:id/revoke", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await load(trx, id).forUpdate("offerPaper").executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, row.sellerId, row.propertyId);
      if (row.result !== "passed") throw new AppError("WRONG_STEP");
      await trx
        .updateTable("offerPaper")
        .set({ result: "failed", note: body.reason, revokedAt: now, revokedBy: person.id, revokeReason: body.reason })
        .where("id", "=", id)
        .execute();
      if (row.kind === "deal") await unproveByPaper(trx, row.offerId);
      await audit(trx, person.id, "paper.revoke", { type: "paper", id }, body.reason);
      await notify(trx, row.sellerId, "offers", "check_revoked", `revoked:${id}`, { reason: body.reason });
      await evaluateSeller(trx, row.sellerId);
      return { result: "revoked" };
    });
  });

  app.post("/staff/documents/:id/refuse", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason }).parse(request.body);
    let file: string | null = null;
    const answer = await change(request, async (trx, person) => {
      // Row rules show this row only to its owner, or to a reviewer who opened it for a case.
      const document = await trx
        .selectFrom("document")
        .where("id", "=", id)
        .select(["accountId", "state"])
        .executeTakeFirst();
      if (!document) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, document.accountId);
      const { rows: sold } = await sql<{ propertyId: string }>`
        select distinct o.property_id as "propertyId" from offer o where o.id in (
          select offer_id from authority where document_id = ${id}
          union select offer_id from offer_paper where document_id = ${id})`.execute(trx);
      for (const { propertyId } of sold) await refuseOwnCase(trx, person, document.accountId, propertyId);
      if (document.state !== "ready") throw new AppError("WRONG_STEP");
      await refuseHeld(trx, person, id);
      const { rows } = await sql<{
        key: string | null;
      }>`select refuse_document(${id}::uuid, ${body.reason}) as key`.execute(trx);
      file = rows[0]!.key;
      await failWaiting(trx, id, person.id, body.reason);
      await audit(trx, person.id, "document.refuse", { type: "document", id }, body.reason);
      await notify(trx, document.accountId, "offers", "file_refused", `document:${id}:refused`, {
        reason: body.reason,
      });
      return { result: "refused" };
    });
    if (file) await remove(file);
    return answer;
  });
}
