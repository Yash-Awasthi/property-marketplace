import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { asAccount, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { evaluateOffer, evaluateSeller, ownersOf } from "../../publishing.ts";
import { settings } from "../../settings.ts";
import { rangeFor } from "../offers.ts";
import { sameFile } from "./papers.ts";
import { approvalMark, approvePrice, keepUntil, reason, refuseOwnCase, verdict } from "./shared.ts";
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
      "authority.expiresAt",
      "offer.sellerId",
      "offer.propertyId",
      "offer.pricePaise",
    ]);

/** Whether the person who said yes has a title of their own that passed. */
const ownerTitlePassed = async (trx: Trx, propertyId: string, owner: string | null) =>
  owner !== null && (await ownersOf(trx, propertyId)).includes(owner);

/** The other listings of this seller that wait for the same file. */
const sameWaiting = (trx: Trx, id: string, row: { documentId: string | null; kind: string; sellerId: string }) =>
  trx
    .selectFrom("authority")
    .innerJoin("offer", "offer.id", "authority.offerId")
    .where("authority.documentId", "=", row.documentId)
    .where(sql<boolean>`authority.kind = ${row.kind}`)
    .where("authority.id", "!=", id)
    .where("authority.result", "=", "pending")
    .where("authority.revokedAt", "is", null)
    .where("offer.sellerId", "=", row.sellerId)
    .select(["authority.id", "authority.offerId", "offer.propertyId"])
    .orderBy("authority.id")
    .forUpdate("authority")
    .execute();

export function authority(app: FastifyInstance) {
  app.get("/staff/authority/:id", async (request) => {
    const person = staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    return asAccount(request.server.db, person.id, async (trx) => {
      const row = await load(trx, id).executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      const ownerTitle =
        row.kind === "owner_consent" ? await ownerTitlePassed(trx, row.propertyId, row.grantedBy) : null;
      return { kind: row.kind, result: row.result, documentId: row.documentId, ownerTitlePassed: ownerTitle };
    });
  });

  app.post("/staff/authority/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict
      .extend({
        documentId: z.uuid().optional(),
        expiresOn: z.iso.date().optional(),
        /** The paper names this person together with another owner. */
        joint: z.boolean().optional(),
        /** The reviewer saw the whole listing beside the paper, and it can be public too. */
        approve: z.boolean().optional(),
        /** Of the listing that the reviewer saw. */
        mark: z.string().max(100).optional(),
        /** The paper names every listing it was sent for, so all are decided. */
        all: z.boolean().optional(),
      })
      .parse(request.body);
    return change(request, async (trx, person) => {
      const row = await load(trx, id).forUpdate("authority").executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, row.sellerId, row.propertyId);
      if (row.grantedBy === person.id) throw new AppError("NOT_ALLOWED");
      if (row.result !== "pending" || row.revokedAt) throw new AppError("WRONG_STEP");
      sameFile(row.documentId, body.documentId);
      if (body.approve) {
        const now = await trx
          .selectFrom("offer")
          .where("id", "=", row.offerId)
          .select(approvalMark.as("mark"))
          .forUpdate()
          .executeTakeFirstOrThrow();
        if (now.mark !== body.mark) throw new AppError("CHANGED");
      }
      if (body.joint && row.kind !== "title") throw new AppError("PAPER_KIND");
      if (
        body.result === "passed" &&
        row.kind === "owner_consent" &&
        !(await ownerTitlePassed(trx, row.propertyId, row.grantedBy))
      ) {
        throw new AppError("WRONG_STEP");
      }
      // An owner who has an account is asked there, whatever a letter says.
      const signed = body.result === "passed" && row.kind === "signed_consent";
      if (signed && (await ownersOf(trx, row.propertyId)).length) throw new AppError("WRONG_STEP");
      const range = signed ? rangeFor(row.pricePaise) : null;
      const expiresAt = body.result === "passed" ? endOfDay(body.expiresOn) : null;
      if (
        body.result === "passed" &&
        ["power_of_attorney", "lease", "signed_consent"].includes(row.kind) &&
        !expiresAt
      ) {
        throw wrongEnd("needed", "Enter the day this paper ends");
      }
      await trx
        .updateTable("authority")
        .set({
          result: body.result,
          note: body.reason,
          checkedBy: person.id,
          checkedAt: now,
          // The months of a consent run from the owner's yes, not from this decision.
          expiresAt: signed
            ? sql<Date>`least(${expiresAt}::timestamptz, now() + make_interval(days => ${settings.consent.days}))`
            : row.kind === "owner_consent"
              ? row.expiresAt
              : expiresAt,
          ...(range && { priceLowPaise: range.low, priceHighPaise: range.high }),
          joint: body.result === "passed" && body.joint === true,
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
      let status = await evaluateOffer(trx, row.offerId);
      if (body.approve && body.result === "passed") {
        const approved = await trx
          .updateTable("offerCheck")
          .set({ result: "passed", reason: body.reason, decidedBy: person.id, decidedAt: now, updatedAt: now })
          .where("offerId", "=", row.offerId)
          .where("kind", "=", "approval")
          .where("result", "=", "pending")
          .returning("kind")
          .executeTakeFirst();
        if (approved) {
          await approvePrice(trx, row.offerId);
          await audit(trx, person.id, "offer.check.approval", { type: "offer", id: row.offerId }, body.reason, {
            result: "passed",
          });
          status = await evaluateOffer(trx, row.offerId);
        }
      }
      // Each letter of an owner names one price, so those are read one by one.
      const together = body.all && row.documentId && row.kind !== "signed_consent";
      const others = together ? await sameWaiting(trx, id, row) : [];
      for (const other of others) {
        await refuseOwnCase(trx, person, row.sellerId, other.propertyId);
        await trx
          .updateTable("authority")
          .set({
            result: body.result,
            note: body.reason,
            checkedBy: person.id,
            checkedAt: now,
            expiresAt,
            joint: body.result === "passed" && body.joint === true,
            reviewedDocumentId: row.documentId,
          })
          .where("id", "=", other.id)
          .execute();
        await audit(trx, person.id, `authority.${body.result}`, { type: "offer", id: other.offerId }, body.reason, {
          kind: row.kind,
          with: id,
        });
        await evaluateOffer(trx, other.offerId);
      }
      return { result: body.result, status, others: others.length };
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
