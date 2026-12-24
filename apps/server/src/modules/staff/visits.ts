import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { metresBetween } from "../../geo.ts";
import { change, idParam, type Person, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { evaluateOffer } from "../../publishing.ts";
import { LAND, settings } from "../../settings.ts";
import { reason, refuseOwnCase, verdict } from "./shared.ts";

const PHOTOS_NEEDED = 2;

const position = z.object({
  latitude: z.number().min(6).max(38),
  longitude: z.number().min(68).max(98),
  accuracyM: z.number().min(0).max(100_000).optional(),
  /** Entered by hand, not read from the phone. A pass then needs a second person. */
  typed: z.boolean().default(false),
});

const completion = verdict.extend({ position }).superRefine((value, ctx) => {
  if (value.position.typed || value.position.accuracyM !== undefined) return;
  ctx.addIssue({
    code: "custom",
    path: ["position", "accuracyM"],
    message: "Send how accurate the position is",
    params: { code: "needed" },
  });
});

interface VisitRecord {
  result: "passed" | "failed";
  reason: string;
  staffId: string;
  position: z.infer<typeof position>;
}

/** A visit whose time was accepted and whose result is not yet written. */
async function openVisit(trx: Trx, person: Person, id: string) {
  const visit = await trx
    .selectFrom("siteVisit")
    .innerJoin("offer", "offer.id", "siteVisit.offerId")
    .innerJoin("property", "property.id", "offer.propertyId")
    .where("siteVisit.id", "=", id)
    .where("siteVisit.result", "=", "pending")
    .where("siteVisit.visitedAt", "is", null)
    .where("siteVisit.cancelledAt", "is", null)
    .where("siteVisit.acceptedAt", "is not", null)
    .select([
      "siteVisit.id",
      "siteVisit.createdAt",
      "siteVisit.findings",
      "offer.id as offerId",
      "offer.sellerId",
      "property.id as propertyId",
      "property.type",
      "property.latitude",
      "property.longitude",
    ])
    .forUpdate("offer")
    .executeTakeFirst();
  if (!visit) throw new AppError("WRONG_STEP");
  await refuseOwnCase(trx, person, visit.sellerId, visit.propertyId);
  return visit;
}
type Visit = Awaited<ReturnType<typeof openVisit>>;

const waitingIn = (visit: Visit) => (visit.findings as { waiting?: VisitRecord }).waiting;

const limitFor = (visit: Visit) => settings.siteVisitMetres[LAND.has(visit.type) ? "land" : "building"];

const metresFromPin = (visit: Visit, at: { latitude: number; longitude: number }) =>
  Math.round(metresBetween([visit.longitude, visit.latitude], [at.longitude, at.latitude]));

/** Staff photos of this visit, without those whose own place shows they were taken somewhere else. */
async function photosThere(trx: Trx, visit: Visit) {
  const rows = await trx
    .selectFrom("media")
    .where("offerId", "=", visit.offerId)
    .where("kind", "=", "photo")
    .where("addedBy", "is not", null)
    .where("state", "in", ["checking", "ready"])
    .where("createdAt", ">=", visit.createdAt)
    .select(["id", "privateDetails"])
    .orderBy("id")
    .execute();
  return rows.flatMap(({ id, privateDetails }) => {
    const own = (privateDetails ?? {}) as { latitude?: number; longitude?: number; takenAt?: string };
    const { latitude, longitude, takenAt } = own;
    const elsewhere =
      latitude !== undefined &&
      longitude !== undefined &&
      metresFromPin(visit, { latitude, longitude }) > limitFor(visit);
    return elsewhere ? [] : [{ id, latitude, longitude, takenAt }];
  });
}

const short = (field: string, code: string, message: string, values: { [name: string]: number }) =>
  new AppError("BAD_REQUEST", { fields: { [field]: message }, problems: { [field]: { code, values } } });

/** What a pass must show: the staff member stood at the pin and took photos there. */
async function proofOf(trx: Trx, visit: Visit, record: VisitRecord) {
  const photos = await photosThere(trx, visit);
  if (record.result === "failed") return photos;
  const most = limitFor(visit);
  if (metresFromPin(visit, record.position) > most) {
    throw short("position", "too_large", `Stand within ${most} m of the pin`, { most });
  }
  if ((record.position.accuracyM ?? 0) > most) {
    throw short("position.accuracyM", "too_large", `The position must be accurate to ${most} m`, { most });
  }
  if (photos.length < PHOTOS_NEEDED) {
    throw short("photos", "too_few", `Take at least ${PHOTOS_NEEDED} photos there`, { least: PHOTOS_NEEDED });
  }
  return photos;
}

/** A refusal also ends an earlier pass, or the land would stay public on it. */
async function endEarlierPasses(trx: Trx, visit: Visit) {
  await trx
    .updateTable("siteVisit")
    .set({ expiresAt: sql`least(expires_at, now())` })
    .where("offerId", "=", visit.offerId)
    .where("result", "=", "passed")
    .execute();
  await sql`update property set location_from = 'map', updated_at = now()
    where id = ${visit.propertyId} and location_from = 'site_visit' and not exists (
      select 1 from site_visit s join offer o on o.id = s.offer_id
      where o.property_id = ${visit.propertyId} and s.result = 'passed' and coalesce(s.expires_at > now(), true))`.execute(
    trx,
  );
}

async function finish(trx: Trx, person: Person, visit: Visit, record: VisitRecord) {
  const photos = await proofOf(trx, visit, record);
  const passed = record.result === "passed";
  const metres = metresFromPin(visit, record.position);
  const findings = {
    text: record.reason,
    metresFromPin: metres,
    typed: record.position.typed,
    photos,
    ...(record.staffId !== person.id && { confirmedBy: person.id }),
  };
  const done = await trx
    .updateTable("siteVisit")
    .set({
      staffId: record.staffId,
      visitedAt: now,
      latitude: record.position.latitude,
      longitude: record.position.longitude,
      accuracyM: record.position.accuracyM ?? null,
      result: record.result,
      note: record.reason,
      expiresAt: passed ? sql<Date>`now() + make_interval(months => ${settings.checkMonths.site_visit})` : null,
      findings: JSON.stringify(findings),
    })
    .where("id", "=", visit.id)
    .where("visitedAt", "is", null)
    .returning("id")
    .executeTakeFirst();
  if (!done) throw new AppError("WRONG_STEP");

  if (passed) {
    await trx
      .updateTable("property")
      .set({ locationFrom: "site_visit", updatedAt: now })
      .where("id", "=", visit.propertyId)
      .execute();
    await notify(trx, visit.sellerId, "offers", "site_visit_passed", `visit:${visit.id}`, { offerId: visit.offerId });
  } else {
    await endEarlierPasses(trx, visit);
    await notify(trx, visit.sellerId, "offers", "check_failed", `visit:${visit.id}`, {
      offerId: visit.offerId,
      reason: record.reason,
    });
  }
  await audit(trx, person.id, `site_visit.${record.result}`, { type: "offer", id: visit.offerId }, record.reason, {
    metres,
    typed: record.position.typed,
  });
  return {
    result: record.result,
    metresFromPin: metres,
    locationConfirmed: passed,
    status: await evaluateOffer(trx, visit.offerId),
  };
}

export function visits(app: FastifyInstance) {
  const { db } = app;

  /** Staff photos stay with the offer and say who took them. The seller cannot change or remove them. */
  app.post("/staff/site-visits/:id/photos", async (request, reply) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const { bytes } = z.object({ bytes: z.int().min(1).max(settings.upload.photo.bytes) }).parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const visit = await openVisit(trx, person, id);
      const day = new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" });
      const row = await trx
        .insertInto("media")
        .values({
          offerId: visit.offerId,
          kind: "photo",
          bytes,
          addedBy: person.id,
          position: 50,
          label: `Staff visit, ${day}, staff ${person.id.slice(-6)}`,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      return { id: row.id, offset: 0 };
    });
    return reply.status(201).send(saved);
  });

  app.post("/staff/site-visits/:id/complete", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = completion.parse(request.body);
    return change(request, async (trx, person) => {
      const visit = await openVisit(trx, person, id);
      const record = { ...body, staffId: person.id };
      if (!(body.position.typed && body.result === "passed")) return finish(trx, person, visit, record);

      await proofOf(trx, visit, record);
      await trx
        .updateTable("siteVisit")
        .set({ findings: JSON.stringify({ waiting: record }) })
        .where("id", "=", id)
        .execute();
      await audit(trx, person.id, "site_visit.typed", { type: "offer", id: visit.offerId }, body.reason);
      return {
        result: "pending" as const,
        secondPerson: true,
        metresFromPin: metresFromPin(visit, body.position),
        locationConfirmed: false,
      };
    });
  });

  /** What a second person is asked to confirm. */
  app.get("/staff/site-visits/:id/waiting", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const row = await db.selectFrom("siteVisit").where("id", "=", id).select("findings").executeTakeFirst();
    if (!row) throw new AppError("NOT_FOUND");
    return { waiting: (row.findings as { waiting?: VisitRecord }).waiting ?? null };
  });

  app.post("/staff/site-visits/:id/confirm", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ decision: z.enum(["approved", "refused"]), reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const visit = await openVisit(trx, person, id);
      const record = waitingIn(visit);
      if (!record) throw new AppError("WRONG_STEP");
      if (record.staffId === person.id) throw new AppError("SECOND_PERSON");
      if (body.decision === "approved") return finish(trx, person, visit, record);

      await trx.updateTable("siteVisit").set({ findings: "{}" }).where("id", "=", id).execute();
      await audit(trx, person.id, "site_visit.typed_refused", { type: "offer", id: visit.offerId }, body.reason);
      return { result: "pending" as const, secondPerson: false };
    });
  });
}
