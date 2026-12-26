import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { asAccount, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { evaluateOffer, evaluateSeller } from "../../publishing.ts";
import { sameFile } from "./papers.ts";
import { keepUntil, reason, refuseOwnCase, verdict } from "./shared.ts";
import { endOfDay, wrongEnd } from "./verifications.ts";

const load = (trx: Trx, id: string) =>
  trx
    .selectFrom("authority")
    .innerJoin("offer", "offer.id", "authority.offerId")
    .where("authority.id", "=", id)
    .select([
      "authority.result",
      "authority.documentId",
      "authority.offerId",
      "authority.kind",
      "authority.grantedBy",
      "authority.revokedAt",
      "offer.sellerId",
      "offer.propertyId",
    ]);

/** Whether the person who said yes has a title of their own that passed, as publishing.ts asks it. */
async function ownerTitlePassed(trx: Trx, offerId: string, propertyId: string, owner: string | null) {
  if (!owner) return false;
  const title = await trx
    .selectFrom("authority")
    .innerJoin("offer", "offer.id", "authority.offerId")
    .where("authority.kind", "=", "title")
    .where("authority.result", "=", "passed")
    .where("authority.revokedAt", "is", null)
    .where(sql<boolean>`coalesce(authority.expires_at > now(), true)`)
    .where("offer.propertyId", "=", propertyId)
    .where("offer.status", "!=", "removed")
    .where((eb) =>
      eb.or([
        eb.and([eb("authority.offerId", "=", offerId), eb("authority.grantedBy", "=", owner)]),
        eb.and([eb("offer.sellerRole", "=", "owner"), eb("offer.sellerId", "=", owner)]),
      ]),
    )
    .select("authority.id")
    .limit(1)
    .executeTakeFirst();
  return title !== undefined;
}

export function authority(app: FastifyInstance) {
  app.get("/staff/authority/:id", async (request) => {
    const person = staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    return asAccount(request.server.db, person.id, async (trx) => {
      const row = await load(trx, id).executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      const ownerTitle =
        row.kind === "owner_consent" ? await ownerTitlePassed(trx, row.offerId, row.propertyId, row.grantedBy) : null;
      return { kind: row.kind, result: row.result, documentId: row.documentId, ownerTitlePassed: ownerTitle };
    });
  });

  app.post("/staff/authority/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict
      .extend({ documentId: z.uuid().optional(), expiresOn: z.iso.date().optional() })
      .parse(request.body);
    return change(request, async (trx, person) => {
      const row = await load(trx, id).forUpdate("authority").executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, row.sellerId, row.propertyId);
      if (row.grantedBy === person.id) throw new AppError("NOT_ALLOWED");
      if (row.result !== "pending" || row.revokedAt) throw new AppError("WRONG_STEP");
      sameFile(row.documentId, body.documentId);
      if (
        body.result === "passed" &&
        row.kind === "owner_consent" &&
        !(await ownerTitlePassed(trx, row.offerId, row.propertyId, row.grantedBy))
      ) {
        throw new AppError("WRONG_STEP");
      }
      const expiresAt = body.result === "passed" ? endOfDay(body.expiresOn) : null;
      if (body.result === "passed" && row.kind === "power_of_attorney" && !expiresAt) {
        throw wrongEnd("needed", "Enter the day the power of attorney ends");
      }
      await trx
        .updateTable("authority")
        .set({
          result: body.result,
          note: body.reason,
          checkedBy: person.id,
          checkedAt: now,
          expiresAt,
          reviewedDocumentId: row.documentId,
        })
        .where("id", "=", id)
        .execute();
      if (row.documentId) await keepUntil(trx, row.documentId);
      await audit(trx, person.id, `authority.${body.result}`, { type: "offer", id: row.offerId }, body.reason, {
        kind: row.kind,
      });
      await notify(trx, row.sellerId, "offers", `authority_${body.result}`, `authority:${id}:decided`, {
        offerId: row.offerId,
        reason: body.reason,
      });
      // The owner sent this paper, so they hear about it too.
      if (row.grantedBy && row.kind === "title") {
        await notify(trx, row.grantedBy, "offers", `authority_${body.result}`, `authority:${id}:decided`, {
          reason: body.reason,
        });
      }
      return { result: body.result, status: await evaluateOffer(trx, row.offerId) };
    });
  });

  app.post("/staff/authority/:id/revoke", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await load(trx, id).forUpdate("authority").executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, row.sellerId, row.propertyId);
      if (row.grantedBy === person.id) throw new AppError("NOT_ALLOWED");
      if (row.result !== "passed" || row.revokedAt) throw new AppError("WRONG_STEP");
      await trx
        .updateTable("authority")
        .set({ note: body.reason, revokedAt: now, revokedBy: person.id, revokeReason: body.reason })
        .where("id", "=", id)
        .execute();
      await audit(trx, person.id, "authority.revoke", { type: "offer", id: row.offerId }, body.reason, {
        kind: row.kind,
      });
      await notify(trx, row.sellerId, "offers", "check_revoked", `revoked:${id}`, {
        offerId: row.offerId,
        reason: body.reason,
      });
      await evaluateSeller(trx, row.sellerId);
      // A broker's offer can rest on this owner's title.
      const others = await trx
        .selectFrom("offer")
        .where("propertyId", "=", row.propertyId)
        .where("sellerId", "!=", row.sellerId)
        .where("status", "in", ["checking", "live"])
        .orderBy("id")
        .select("id")
        .execute();
      for (const offer of others) await evaluateOffer(trx, offer.id);
      return { result: "revoked" };
    });
  });
}
