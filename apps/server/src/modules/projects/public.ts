import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { bySystem } from "../../acting.ts";
import { type Db, sql } from "../../db.ts";
import { districtHi } from "../../districts.ts";
import { AppError } from "../../errors.ts";
import { degreesFor, metresBetween } from "../../geo.ts";
import { idParam } from "../../http.ts";
import { settings } from "../../settings.ts";
import { visibility } from "../../visibility.ts";
import { progressOf, registrationsOf, unitTypesOf } from "./shared.ts";

/** The builder's offer speaks for the project. A sale offer goes before a rent offer, then the oldest. */
const builderOffer = (db: Db, propertyId: string) =>
  db
    .selectFrom("offer")
    .innerJoin("account", "account.id", "offer.sellerId")
    .where("offer.propertyId", "=", propertyId)
    .where("offer.status", "=", "live")
    .where("offer.sellerRole", "=", "builder")
    .select(["offer.id", "offer.sellerId", "account.displayName"])
    .orderBy(sql`offer.intent = 'sale'`, "desc")
    .orderBy("offer.publishedAt")
    .orderBy("offer.id")
    .limit(1)
    .executeTakeFirst();

/** Flats and shops of the project that have a live offer, one row for sale and one for rent. */
async function flatsOf(db: Db, projectId: string) {
  const { rows } = await sql<{
    id: string;
    type: string;
    bedrooms: number | null;
    areaSqft: number;
    tower: string | null;
    intent: "sale" | "rent";
    pricePaise: number;
  }>`
    select p.id, p.type, p.bedrooms, p.area_sqft, p.details -> 'identity' ->> 'tower' as tower, o.intent,
      min(o.price_paise) as price_paise
    from property p join offer o on o.property_id = p.id and o.status = 'live'
    where p.project_id = ${projectId} and p.status <> 'merged'
    group by p.id, o.intent
    order by tower nulls first, p.bedrooms, p.area_sqft, p.id, o.intent
    limit 200`.execute(db);
  return rows;
}

const projectOf = bySystem(async (db: Db, id: string) => {
  const property = await db
    .selectFrom("property")
    .innerJoin("locality", "locality.id", "property.localityId")
    .where("property.id", "=", id)
    .where("property.type", "=", "project")
    .select([
      "property.id",
      sql<string>`coalesce(property.project_name, property.typed_address)`.as("name"),
      "property.typedAddress",
      "property.areaSqft",
      "property.details",
      "property.stateCode",
      "locality.id as localityId",
      "locality.nameEn",
      "locality.nameHi",
      "locality.district",
    ])
    .executeTakeFirst();
  if (!property) throw new AppError("NOT_FOUND");
  const { details, stateCode, ...shown } = property;
  const facts = details as {
    identity?: { reraNumber?: string };
    readyBy?: string;
    totalUnits?: number;
    demonstration?: boolean;
  };
  const offer = await builderOffer(db, id);
  const [unitTypes, progress, registrations] = offer
    ? await Promise.all([
        unitTypesOf(db, offer.id),
        progressOf(db, offer.id, 1, true),
        registrationsOf(db, offer.id, offer.sellerId),
      ])
    : [[], [], []];
  return {
    ...shown,
    districtHi: await districtHi(db, stateCode, property.district),
    reraNumber: facts.identity?.reraNumber ?? null,
    readyBy: facts.readyBy ?? null,
    totalUnits: facts.totalUnits ?? null,
    demonstration: facts.demonstration === true,
    builder: offer ? { id: offer.sellerId, name: offer.displayName } : null,
    unitTypes: unitTypes.map(({ planMediaId: _, ...type }) => type),
    progress: progress[0] ?? null,
    registrations: registrations.map(({ id: _, ...registration }) => registration),
    flats: await flatsOf(db, id),
  };
});

/** Public projects close enough to a pin that a flat there could belong to one of them. */
const near = bySystem(async (db: Db, latitude: number, longitude: number) => {
  const most = settings.pinReviewKm * 1000;
  const reach = degreesFor(most, latitude);
  const { rows } = await sql<{ id: string; name: string; latitude: number; longitude: number }>`
    select p.id, coalesce(p.project_name, p.typed_address) as name, p.latitude, p.longitude
    from property p
    where p.type = 'project' and p.status = 'open'
      and point(p.longitude, p.latitude) <@ box(point(${longitude - reach}, ${latitude - reach}), point(${longitude + reach}, ${latitude + reach}))
      and exists (select 1 from offer o where o.property_id = p.id and o.status = 'live')
    order by point(p.longitude, p.latitude) <-> point(${longitude}, ${latitude})
    limit 20`.execute(db);
  return rows
    .filter((row) => metresBetween([longitude, latitude], [row.longitude, row.latitude]) <= most)
    .map(({ id, name }) => ({ id, name }));
});

export function publicProject(app: FastifyInstance) {
  const { db } = app;

  app.get("/projects/near", { config: { reads: "typing" } }, async (request) => {
    const { latitude, longitude } = z
      .strictObject({
        latitude: z.coerce.number<string>().min(6).max(38),
        longitude: z.coerce.number<string>().min(68).max(98),
      })
      .parse(request.query);
    return { items: await near(db, latitude, longitude) };
  });

  app.get("/projects/:id", { config: { reads: "page" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    const shown = await visibility(db, id);
    if (shown.page === "hidden" && shown.movedTo) return { movedTo: shown.movedTo };
    // A closed page shows only the kind and place, which the property page does.
    if (shown.page !== "public") throw new AppError("NOT_FOUND");
    return projectOf(db, id);
  });
}
