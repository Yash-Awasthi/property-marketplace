import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { metresBetween } from "../../geo.ts";
import { change, idParam, type Person, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { evaluateOffer } from "../../publishing.ts";
import { settings } from "../../settings.ts";
import { startCheckCall } from "../calls.ts";
import {
  checksOf,
  endCheckCalls,
  isWaiting,
  type Kind,
  mayJoin,
  openCall,
  shown,
  TABLE,
  wasAnswered,
} from "../live-checks.ts";
import { reason, refuseOwnCase, verdict } from "./shared.ts";

/** A check still to be done, on an offer that is not the reviewer's own case. */
async function waitingCase(trx: Trx, person: Person, kind: Kind, id: string) {
  const found = (await checksOf(trx, kind, "id", id))[0];
  if (!found) throw new AppError("WRONG_STEP");
  // Everyone who changes a check holds its offer, so what is read after the lock is what counts.
  const offer = await trx
    .selectFrom("offer")
    .where("id", "=", found.offerId)
    .select(["sellerId", "propertyId", "status"])
    .forUpdate()
    .executeTakeFirstOrThrow();
  const check = (await checksOf(trx, kind, "id", id))[0];
  if (!check || !isWaiting(check)) throw new AppError("WRONG_STEP");
  await refuseOwnCase(trx, person, offer.sellerId, offer.propertyId);
  return { check, offer };
}

const completion = verdict
  .extend({
    checklist: z.object({
      sellerFaceMatchesIdentity: z.boolean(),
      placeMatchesPin: z.boolean(),
      boundaryShown: z.boolean(),
      nobodyElseInPossession: z.boolean(),
    }),
    /** Where the seller's phone was during the call. */
    position: z
      .object({
        latitude: z.number().min(6).max(38),
        longitude: z.number().min(68).max(98),
        accuracyM: z.number().min(0).max(100_000).optional(),
      })
      .optional(),
    cornersSeen: z.int().min(0).max(100).optional(),
    papersShown: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.result === "failed") return;
    const wrong = (path: string, message: string, code: string, values?: Record<string, number>) =>
      ctx.addIssue({ code: "custom", path: [path], message, params: { code, values } });
    if (!Object.values(value.checklist).every(Boolean)) wrong("checklist", "Every point must be yes to pass", "wrong");
    if (!value.position) wrong("position", "Record the position", "needed");
    if ((value.cornersSeen ?? 0) < 3) wrong("cornersSeen", "At least 3 corners", "too_small", { least: 3 });
    if (!value.papersShown?.length) wrong("papersShown", "Record the papers shown", "too_few", { least: 1 });
  });

export function liveVideo(app: FastifyInstance) {
  const { db } = app;

  for (const [path, kind] of [
    ["live-video", "video"],
    ["site-visits", "visit"],
  ] as const) {
    const table = TABLE[kind];

    app.get(`/staff/${path}/:id`, async (request) => {
      staff(request, "reviewer");
      const { id } = idParam.parse(request.params);
      return db.transaction().execute(async (trx) => {
        const check = (await checksOf(trx, kind, "id", id))[0];
        if (!check) throw new AppError("NOT_FOUND");
        const call = kind === "video" ? await openCall(trx, id) : undefined;
        return { ...shown(kind, check), offerId: check.offerId, staffId: check.staffId, callId: call?.id ?? null };
      });
    });

    app.post(`/staff/${path}/:id/accept`, async (request) => {
      staff(request, "reviewer");
      const { id } = idParam.parse(request.params);
      const { at } = z.object({ at: z.iso.datetime({ offset: true }) }).parse(request.body);
      const when = new Date(at);
      return change(request, async (trx, person) => {
        const { check, offer } = await waitingCase(trx, person, kind, id);
        if (check.acceptedAt || ["closed", "expired", "removed"].includes(offer.status)) {
          throw new AppError("WRONG_STEP");
        }
        const offered = check.proposedTimes.length ? check.proposedTimes : [check.scheduledAt];
        if (!offered.some((time) => time?.getTime() === when.getTime()) || when.getTime() <= Date.now()) {
          throw new AppError("BAD_REQUEST", {
            fields: { at: "Choose one of the offered times that has not passed" },
            problems: { at: { code: when.getTime() <= Date.now() ? "time_past" : "wrong_choice" } },
          });
        }
        const set = { scheduledAt: when, acceptedAt: new Date() };
        if (kind === "video") {
          await trx
            .updateTable("liveVideoCheck")
            .set({ ...set, reviewerId: person.id })
            .where("id", "=", id)
            .execute();
        } else {
          await trx
            .updateTable("siteVisit")
            .set({ ...set, staffId: person.id })
            .where("id", "=", id)
            .execute();
        }
        await notify(trx, offer.sellerId, "visits", "visit_confirmed", `${path}:${id}:confirmed:${Date.now()}`, {
          offerId: check.offerId,
        });
        return { id, at: when };
      });
    });

    /** Also how a missed appointment is cleared, so this works after its time has come. */
    app.post(`/staff/${path}/:id/cancel`, async (request, reply) => {
      staff(request, "reviewer");
      const { id } = idParam.parse(request.params);
      const body = z.object({ reason }).parse(request.body);
      await change(request, async (trx, person) => {
        const { check, offer } = await waitingCase(trx, person, kind, id);
        if (kind === "video" && check.staffId) await endCheckCalls(trx, offer.sellerId, person.id, id);
        await trx
          .updateTable(table)
          .set({ cancelledAt: new Date(), cancelledBy: person.id, note: body.reason })
          .where("id", "=", id)
          .execute();
        await audit(trx, person.id, `${path}.cancel`, { type: "offer", id: check.offerId }, body.reason);
        await notify(trx, offer.sellerId, "visits", "visit_cancelled", `${path}:${id}:cancelled`, {
          offerId: check.offerId,
          reason: body.reason,
        });
      });
      return reply.status(204).send();
    });
  }

  /** The reviewer opens the call from the case. A call that already rings is given back, to be answered. */
  app.post("/staff/live-video/:id/call", async (request, reply) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const saved = await change(request, async (trx, person) => {
      const { check } = await waitingCase(trx, person, "video", id);
      if (check.staffId !== person.id || !mayJoin(check)) throw new AppError("WRONG_STEP");
      return (await openCall(trx, id)) ?? { ...(await startCheckCall(trx, person, id)), startedBy: person.id };
    });
    return reply.status(201).send(saved);
  });

  app.post("/staff/live-video/:id/complete", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = completion.parse(request.body);
    return change(request, async (trx, person) => {
      const { check, offer } = await waitingCase(trx, person, "video", id);
      if (!check.acceptedAt) throw new AppError("WRONG_STEP");
      // A pass needs a call that took place, held by the one who passes it.
      if (body.result === "passed" && (check.staffId !== person.id || !(await wasAnswered(trx, id)))) {
        throw new AppError("WRONG_STEP");
      }
      await endCheckCalls(trx, offer.sellerId, person.id, id);
      const property = await trx
        .selectFrom("property")
        .where("id", "=", offer.propertyId)
        .select(["latitude", "longitude"])
        .executeTakeFirstOrThrow();
      const position = body.position && {
        ...body.position,
        metresFromPin: Math.round(
          metresBetween([property.longitude, property.latitude], [body.position.longitude, body.position.latitude]),
        ),
      };
      const record = { ...body.checklist, cornersSeen: body.cornersSeen, papersShown: body.papersShown };
      await trx
        .updateTable("liveVideoCheck")
        .set({
          result: body.result,
          checklist: JSON.stringify(record),
          position: position ? JSON.stringify(position) : null,
          note: body.reason,
          reviewerId: person.id,
          completedAt: now,
          expiresAt:
            body.result === "passed"
              ? sql<Date>`now() + make_interval(months => ${settings.checkMonths.live_video})`
              : null,
        })
        .where("id", "=", id)
        .execute();
      await audit(
        trx,
        person.id,
        `live_video.${body.result}`,
        { type: "offer", id: check.offerId },
        body.reason,
        record,
      );
      await notify(trx, offer.sellerId, "offers", `live_video_${body.result}`, `video:${id}`, {
        offerId: check.offerId,
        reason: body.reason,
      });
      return { result: body.result, status: await evaluateOffer(trx, check.offerId) };
    });
  });
}
