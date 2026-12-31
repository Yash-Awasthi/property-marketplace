import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem, bySystem } from "../acting.ts";
import { type Db, sql } from "../db.ts";
import { districtHi } from "../districts.ts";
import { AppError } from "../errors.ts";
import { metresBetween } from "../geo.ts";
import { change, idParam, limit, signedIn } from "../http.ts";
import { withoutOwners } from "../land-record-supplier.ts";
import { propertyFacts } from "../matching.ts";
import { saleWaits } from "../sales.ts";
import { switches } from "../settings.ts";
import { rulesFor } from "../state-rules.ts";
import { travelTimes } from "../travel-time.ts";
import { countViews, viewsWith, writeViews } from "../views.ts";
import { shownProperty, visibility } from "../visibility.ts";
import { answerTime } from "./leads.ts";
import { belongs } from "./offers.ts";

/** Approved sellers. Order: the proven owner, number of checks passed, latest confirmation. Payment has no effect. */
export const sellersOf = bySystem(async (db: Db, propertyId: string) => {
  const property = await db
    .selectFrom("property")
    .where("id", "=", propertyId)
    .select(["type", "details"])
    .executeTakeFirst();
  const project =
    property?.type === "project" ? (property.details as { identity?: { reraNumber?: string } }).identity : undefined;
  const rows = await db
    .selectFrom("offer")
    .innerJoin("account", "account.id", "offer.sellerId")
    .where("offer.propertyId", "=", propertyId)
    .where("offer.status", "=", "live")
    .select((eb) => [
      "offer.id as offerId",
      "offer.sellerId",
      "account.displayName as name",
      sql<string | null>`office_name(offer.organisation_id)`.as("office"),
      "offer.sellerRole as role",
      "offer.intent",
      "offer.pricePaise",
      "offer.depositPaise",
      sql<
        { sharing: number; pricePaise: number; depositPaise: number; freeBeds: number }[] | undefined
      >`(select json_agg(json_build_object('sharing', g.sharing, 'pricePaise', g.price_paise, 'depositPaise', g.deposit_paise, 'freeBeds', g.free_beds) order by g.sharing)
        from pg_room g where g.offer_id = ${eb.ref("offer.id")})`.as("rooms"),
      "offer.maintenancePaise",
      "offer.brokeragePaise",
      "offer.availableFrom",
      "offer.noticePeriodDays",
      "offer.lockInMonths",
      "offer.yearlyIncreasePercent",
      "offer.description",
      "offer.ownership",
      "offer.ownershipAt",
      "offer.publishedAt",
      "offer.updatedAt",
      "offer.availabilityConfirmedAt",
      answerTime(eb.ref("offer.sellerId")).as("answerMinutes"),
      sql<boolean>`verified_seller(${eb.ref("offer.sellerId")})`.as("verified"),
      sql<number>`(select deals from confirmed_deals(${eb.ref("offer.sellerId")}))`.as("deals"),
      sql<Check[]>`(
        select coalesce(json_agg(json_build_object('kind', v.kind, 'provider', v.provider, 'checkedAt', greatest(v.checked_at, v.looked_again_at), 'expiresAt', v.expires_at, 'reference', v.reference) order by v.kind), '[]')
        from (select distinct on (kind, case when kind = 'rera_project' then reference end) * from verification
          where ((account_id = ${eb.ref("offer.sellerId")} and organisation_id is null) or organisation_id = ${eb.ref("offer.organisationId")}) and revoked_at is null
          order by kind, case when kind = 'rera_project' then reference end, created_at desc) v
        where v.result = 'passed' and (v.expires_at is null or v.expires_at > now())
      )`.as("checks"),
      sql<{ kind: string; checkedAt: string }[]>`(
        select coalesce(json_agg(json_build_object('kind', a.kind, 'checkedAt', a.checked_at)), '[]')
        from authority a where a.offer_id = ${eb.ref("offer.id")} and a.result = 'passed' and a.revoked_at is null
          and coalesce(a.expires_at > now(), true)
      )`.as("authority"),
      sql<
        string | null
      >`(select max(completed_at) from live_video_check l where l.offer_id = ${eb.ref("offer.id")} and l.result = 'passed' and coalesce(l.expires_at > now(), true))`.as(
        "liveVideoAt",
      ),
      sql<{ visitedAt: string; staff: string } | null>`(
        select json_build_object('visitedAt', s.visited_at, 'staff', '')
        from site_visit s where s.offer_id = ${eb.ref("offer.id")} and s.result = 'passed' and coalesce(s.expires_at > now(), true)
        order by s.visited_at desc limit 1
      )`.as("siteVisit"),
      sql<{ kind: string; result: string }[]>`(
        select coalesce(json_agg(json_build_object('kind', d.kind, 'result', d.result)), '[]')
        from (select distinct on (kind) kind, result from offer_paper where offer_id = ${eb.ref("offer.id")} and kind <> 'deal'
          order by kind, created_at desc) d
      )`.as("papers"),
      sql<{ average: number; count: number }>`(
        select json_build_object('average', round(avg(rating), 1), 'count', count(*))
        from review r where r.subject_id = ${eb.ref("offer.sellerId")} and r.hidden_reason is null
      )`.as("reviews"),
    ])
    .execute();
  const offers = rows.map((row) => ({
    ...row,
    /** The title of this owner has passed. */
    proven: row.role === "owner" && row.authority.some((paper) => paper.kind === "title"),
    checks: row.checks
      .filter((check) => belongs(row.role, check, project?.reraNumber))
      .map(({ reference: _, ...check }) => check),
  }));
  const strength = (row: (typeof offers)[number]) =>
    row.checks.length + row.authority.length + (row.liveVideoAt ? 1 : 0) + (row.siteVisit ? 1 : 0);
  const fresh = (row: (typeof offers)[number]) => row.availabilityConfirmedAt?.getTime() ?? 0;
  return offers.sort((a, b) => Number(b.proven) - Number(a.proven) || strength(b) - strength(a) || fresh(b) - fresh(a));
});

interface Check {
  kind: string;
  provider: string;
  checkedAt: string;
  expiresAt: string | null;
  reference: string | null;
}

/** The project page of this property: its own, or that of the project it is in. Only one that is public. */
async function projectOf(db: Db, id: string) {
  const project = await db
    .selectFrom("property as own")
    .innerJoin("property as p", (join) =>
      join.on((eb) => eb("p.id", "=", sql<string>`coalesce(own.project_id, own.id)`)),
    )
    .where("own.id", "=", id)
    .where("p.type", "=", "project")
    .select(["p.id", sql<string>`coalesce(p.project_name, p.typed_address)`.as("name")])
    .executeTakeFirst();
  if (!project || (await visibility(db, project.id)).page !== "public") return null;
  return project;
}

export async function properties(app: FastifyInstance) {
  const { db } = app;
  const write = () => writeViews(db).catch((error) => app.log.warn({ err: error }, "views not counted"));
  const timer = setInterval(write, 10_000).unref();
  app.addHook("onClose", async () => {
    clearInterval(timer);
    await write();
  });

  app.get("/properties/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const shown = await visibility(db, id);
    if (shown.page === "hidden") {
      if (shown.movedTo) return { movedTo: shown.movedTo };
      throw new AppError("NOT_FOUND");
    }
    const closed = shown.page === "closed";
    const property = await db
      .selectFrom("property")
      .innerJoin("locality", "locality.id", "property.localityId")
      .where("property.id", "=", id)
      .select([
        "property.id",
        "property.type",
        "property.status",
        "property.mergedInto",
        "property.typedAddress",
        "property.pinCode",
        "property.latitude",
        "property.longitude",
        "property.locationFrom",
        "property.areaSqft",
        "property.bedrooms",
        "property.details",
        "property.boundaryGeojson",
        "property.stateCode",
        "property.updatedAt",
        "locality.id as localityId",
        "locality.nameEn",
        "locality.nameHi",
        "locality.district",
      ])
      .executeTakeFirstOrThrow();

    const sellers = await sellersOf(db, id);
    const offerIds = sellers.map((seller) => seller.offerId);
    const files = offerIds.length
      ? await db
          .selectFrom("media")
          .where("offerId", "in", offerIds)
          .where("state", "=", "ready")
          .select([
            "id",
            "offerId",
            "kind",
            "variants",
            "publicKey",
            "hostedUrl",
            "altered",
            sql<boolean>`picture_in_doubt(media.id)`.as("inDoubt"),
            "label",
            "hotspots",
            "position",
            "sha256",
          ])
          .orderBy(sql`case kind when 'photo' then 0 else 1 end`)
          .orderBy("position")
          .orderBy("id")
          .execute()
      : [];
    // Sellers often send the same file. It is shown once.
    const seen = new Set<string>();
    const media = files.flatMap(({ sha256, ...file }) => {
      const key = `${file.kind}|${sha256?.toString("hex") ?? file.id}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [file];
    });
    // These two numbers are public, the others are for staff.
    const keys = await asSystem(() =>
      db
        .selectFrom("propertyIdentity")
        .where("propertyId", "=", id)
        .where("kind", "in", ["ulpin", "rera_project"])
        .select(["kind", "key"])
        .execute(),
    );
    const set = await db.transaction().execute((trx) => rulesFor(trx, property.stateCode));

    countViews(request, sellers);
    const views = closed ? 0 : await viewsWith(db, id, sellers, request.person?.id);
    const saved =
      request.person &&
      (await db
        .selectFrom("savedProperty")
        .where("accountId", "=", request.person.id)
        .where("propertyId", "=", id)
        .select("propertyId")
        .executeTakeFirst());

    const {
      identity,
      addedBy: _,
      ...details
    } = property.details as {
      identity?: { khasra?: string; plot?: string; building?: string; tower?: string };
      addedBy?: string;
    };
    return {
      ...property,
      project: closed ? null : await projectOf(db, id),
      // A closed page keeps only the kind and size of the property and its locality.
      details: closed ? { demonstration: (details as { demonstration?: boolean }).demonstration } : details,
      ...(closed && { typedAddress: "", pinCode: "" }),
      ...(!shown.exactPlace && { ...shown.centre, boundaryGeojson: null }),
      page: shown.page,
      exactPlace: shown.exactPlace,
      // Flat and door numbers stay private until a visit is confirmed.
      identity: closed
        ? {}
        : {
            khasra: identity?.khasra,
            plot: identity?.plot,
            building: identity?.building,
            tower: identity?.tower,
            ulpin: keys.find((key) => key.kind === "ulpin")?.key.split("|")[1],
            reraNumber: keys.find((key) => key.kind === "rera_project")?.key.split("|")[2],
          },
      districtHi: await districtHi(db, property.stateCode, property.district),
      available: sellers.length > 0,
      postedAt:
        sellers.flatMap((offer) => offer.publishedAt ?? []).sort((a, b) => a.getTime() - b.getTime())[0] ?? null,
      // Also while the owners are asked whether it is sold.
      frozen: property.status === "frozen" || (await db.transaction().execute((trx) => saleWaits(trx, id))),
      sellers,
      media,
      saved: Boolean(saved),
      views,
      rules: set && {
        stampDutyPercent: set.rules.stampDutyPercent,
        registrationPercent: set.rules.registrationPercent,
        reminders: set.rules.reminders,
        papers: set.rules.papers.filter(
          (paper) => (paper.for === "land") === (property.type === "plot" || property.type === "farmland"),
        ),
        farmlandBuyers: property.type === "farmland" ? set.rules.farmlandBuyers : null,
        effectiveFrom: set.effectiveFrom,
        version: set.version,
      },
    };
  });

  /**
   * What the website's kept page cannot say, asked by the browser: the saved mark of the person, and
   * the view to count. The offers are kept a minute, so most visits need no query.
   */
  const viewed = new Map<string, { until: number; offers: ReturnType<typeof offersOf> }>();
  const offersOf = (id: string) =>
    db
      .selectFrom("offer")
      .where("propertyId", "=", id)
      .where("status", "=", "live")
      .select(["id as offerId", "sellerId"])
      .execute();

  app.get("/properties/:id/mine", { config: { reads: "page" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    let kept = viewed.get(id);
    if (!kept || kept.until < Date.now()) {
      if (viewed.size >= 10_000) viewed.clear();
      kept = { until: Date.now() + 60_000, offers: offersOf(id) };
      viewed.set(id, kept);
      kept.offers.catch(() => viewed.delete(id));
    }
    // An offer that closed within the minute may count once more. Its row is still there.
    const offers = await kept.offers;
    countViews(request, offers);
    const saved =
      request.person &&
      (await db
        .selectFrom("savedProperty")
        .where("accountId", "=", request.person.id)
        .where("propertyId", "=", id)
        .select("propertyId")
        .executeTakeFirst());
    return {
      saved: Boolean(saved),
      ...(request.person && { views: await viewsWith(db, id, offers, request.person.id) }),
    };
  });

  app.get("/properties/:id/sellers", async (request) => {
    const { id } = idParam.parse(request.params);
    await shownProperty(db, id);
    return { items: await sellersOf(db, id), order: ["proven_owner", "checks_passed", "availability_confirmed"] };
  });

  app.get("/properties/:id/history", async (request) => {
    const { id } = idParam.parse(request.params);
    await shownProperty(db, id);
    const [prices, events] = await Promise.all([
      // Only what was public: a price typed into a draft counts from the day it was shown, or not at all.
      sql<{ intent: string; sellerRole: string; pricePaise: number; recordedAt: Date }>`
        with own as (select id, intent, seller_role from offer where property_id = ${id} and published_at is not null),
        price as (
          select h.id, h.offer_id, h.price_paise, h.recorded_at,
            lead(h.recorded_at) over (partition by h.offer_id order by h.recorded_at, h.id) as ended_at
          from price_history h join own on own.id = h.offer_id),
        step as (
          select e.offer_id, e.to_status, e.recorded_at,
            lead(e.recorded_at) over (partition by e.offer_id order by e.recorded_at, e.id) as ended_at
          from offer_event e join own on own.id = e.offer_id)
        select own.intent, own.seller_role, price.price_paise, min(greatest(price.recorded_at, step.recorded_at)) as recorded_at
        from own join price on price.offer_id = own.id
          join step on step.offer_id = own.id and step.to_status = 'live'
            and price.recorded_at < coalesce(step.ended_at, 'infinity') and step.recorded_at < coalesce(price.ended_at, 'infinity')
        group by own.id, own.intent, own.seller_role, price.id, price.price_paise
        order by recorded_at, price.id limit 500`
        .execute(db)
        .then(({ rows }) => rows),
      db
        .selectFrom("offerEvent")
        .innerJoin("offer", "offer.id", "offerEvent.offerId")
        .where("offer.propertyId", "=", id)
        .where("offer.publishedAt", "is not", null)
        .where("offerEvent.toStatus", "in", ["live", "closed", "expired"])
        .select(["offer.intent", "offer.sellerRole", "offerEvent.toStatus as status", "offerEvent.recordedAt"])
        .orderBy("offerEvent.recordedAt")
        .limit(500)
        .execute(),
    ]);
    return { prices, events };
  });

  /** Straight-line distance, and travel by road where the supplier of the map gives it. */
  app.get("/properties/:id/distances", async (request) => {
    const { id } = idParam.parse(request.params);
    const own = z
      .object({ latitude: z.coerce.number().min(6).max(38), longitude: z.coerce.number().min(68).max(98) })
      .partial()
      .parse(request.query);
    const { exactPlace } = await shownProperty(db, id);
    // Distances from the exact pin would give the pin away.
    if (!exactPlace) return { items: [], basis: "straight_line", chosen: null };
    const property = await db
      .selectFrom("property")
      .where("id", "=", id)
      .select(["latitude", "longitude"])
      .executeTakeFirstOrThrow();
    const from = [property.longitude, property.latitude] as [number, number];
    const near = await db
      .selectFrom("place")
      .where(
        sql<boolean>`point(longitude, latitude) <@ box(point(${from[0] - 0.1}, ${from[1] - 0.1}), point(${from[0] + 0.1}, ${from[1] + 0.1}))`,
      )
      .select(["id", "kind", "nameEn", "nameHi", "latitude", "longitude", "source", "licence", "seenOn"])
      .orderBy(sql`point(longitude, latitude) <-> point(${from[0]}, ${from[1]})`)
      .limit(2000)
      .execute();
    const items = near
      .map((place) => ({ ...place, metres: Math.round(metresBetween(from, [place.longitude, place.latitude])) }))
      .sort((a, b) => a.metres - b.metres);
    const nearest = [...new Set(items.map((item) => item.kind))].flatMap((kind) =>
      items.filter((item) => item.kind === kind).slice(0, 3),
    );
    const travel = await travelTimes(db, from, nearest);
    return {
      items: nearest.map(({ id: placeId, latitude: _latitude, longitude: _longitude, ...place }) => ({
        ...place,
        travel: travel.get(placeId),
      })),
      basis: "straight_line",
      chosen:
        own.latitude !== undefined && own.longitude !== undefined
          ? { metres: Math.round(metresBetween(from, [own.longitude, own.latitude])) }
          : null,
    };
  });

  app.get("/properties/:id/land-record", async (request) => {
    signedIn(request);
    const { id } = idParam.parse(request.params);
    if ((await shownProperty(db, id)).page === "closed") return { record: null, certified: false };
    const rows = await asSystem(() =>
      db
        .selectFrom("landRecord")
        .where("propertyId", "=", id)
        // With the switch off, only what staff typed.
        .$if(!switches.landRecords, (query) => query.where("supplier", "is", null))
        .orderBy("fetchedAt", "desc")
        .orderBy("id")
        .select(["source", "isCertified", "record", "fetchedAt", "recordedOn"])
        .limit(10)
        .execute(),
    );
    // One answer of a source can hold several records; they share the time.
    const records = rows
      .filter((row) => row.fetchedAt.valueOf() === rows[0]!.fetchedAt.valueOf())
      .map((row) => ({ ...row, record: withoutOwners(row.record) }));
    return { record: records[0] ?? null, records, certified: records[0]?.isCertified ?? false };
  });

  app.post("/properties/:id/corrections", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const point = z.tuple([z.number().min(68).max(98), z.number().min(6).max(38)]);
    const body = z
      .strictObject({
        proposed: z
          .strictObject({
            typedAddress: z.string().trim().min(10).max(300),
            pinCode: z.string().regex(/^[1-9]\d{5}$/),
            latitude: z.number().min(6).max(38),
            longitude: z.number().min(68).max(98),
            areaSqft: z.number().positive().max(1e9),
            bedrooms: z.int().min(0).max(50),
            boundary: z.array(point).min(3).max(200),
            details: propertyFacts,
          })
          .partial()
          .refine((value) => Object.keys(value).length > 0, "Say what to change"),
        reason: z.string().trim().min(10).max(1000),
      })
      .parse(request.body);
    await limit(db, `correction:${signedIn(request).id}`, 20, 86_400);
    const saved = await change(request, async (trx, person) => {
      const seller = await trx
        .selectFrom("offer")
        .where("propertyId", "=", id)
        .where("sellerId", "=", person.id)
        .where("status", "in", ["draft", "checking", "live", "paused"])
        .select("id")
        .limit(1)
        .executeTakeFirst();
      if (!seller) throw new AppError("NOT_ALLOWED");
      return trx
        .insertInto("propertyCorrection")
        .values({
          propertyId: id,
          requestedBy: person.id,
          proposed: JSON.stringify(body.proposed),
          reason: body.reason,
        })
        .returning(["id", "result", "createdAt"])
        .executeTakeFirstOrThrow();
    });
    return reply.status(201).send(saved);
  });
}
