import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { type Db, sql } from "../db.ts";
import { AppError } from "../errors.ts";
import { metresBetween } from "../geo.ts";
import { change, idParam, limit, signedIn } from "../http.ts";
import { propertyFacts } from "../matching.ts";
import { rulesFor } from "../state-rules.ts";

/** Approved sellers. Order: number of checks passed, then latest confirmation. Payment has no effect. */
export async function sellersOf(db: Db, propertyId: string) {
  const rows = await db
    .selectFrom("offer")
    .innerJoin("account", "account.id", "offer.sellerId")
    .where("offer.propertyId", "=", propertyId)
    .where("offer.status", "=", "live")
    .select((eb) => [
      "offer.id as offerId",
      "offer.sellerId",
      "account.displayName as name",
      "offer.sellerRole as role",
      "offer.intent",
      "offer.pricePaise",
      "offer.depositPaise",
      "offer.maintenancePaise",
      "offer.brokeragePaise",
      "offer.availableFrom",
      "offer.noticePeriodDays",
      "offer.description",
      "offer.publishedAt",
      "offer.updatedAt",
      "offer.availabilityConfirmedAt",
      sql<{ kind: string; provider: string; checkedAt: string; expiresAt: string | null }[]>`(
        select coalesce(json_agg(json_build_object('kind', v.kind, 'provider', v.provider, 'checkedAt', v.checked_at, 'expiresAt', v.expires_at) order by v.kind), '[]')
        from (select distinct on (kind) * from verification where account_id = ${eb.ref("offer.sellerId")} order by kind, created_at desc) v
        where v.result = 'passed' and (v.expires_at is null or v.expires_at > now())
      )`.as("checks"),
      sql<{ kind: string; checkedAt: string }[]>`(
        select coalesce(json_agg(json_build_object('kind', a.kind, 'checkedAt', a.checked_at)), '[]')
        from authority a where a.offer_id = ${eb.ref("offer.id")} and a.result = 'passed' and a.revoked_at is null
      )`.as("authority"),
      sql<
        string | null
      >`(select max(completed_at) from live_video_check l where l.offer_id = ${eb.ref("offer.id")} and l.result = 'passed')`.as(
        "liveVideoAt",
      ),
      sql<{ visitedAt: string; staff: string } | null>`(
        select json_build_object('visitedAt', s.visited_at, 'staff', left(s.staff_id::text, 8))
        from site_visit s where s.offer_id = ${eb.ref("offer.id")} and s.visited_at is not null order by s.visited_at desc limit 1
      )`.as("siteVisit"),
      sql<{ kind: string; result: string }[]>`(
        select coalesce(json_agg(json_build_object('kind', d.kind, 'result', d.result)), '[]')
        from (select distinct on (kind) kind, result from offer_paper where offer_id = ${eb.ref("offer.id")} order by kind, created_at desc) d
      )`.as("papers"),
      sql<{ average: number; count: number }>`(
        select json_build_object('average', round(avg(rating), 1), 'count', count(*))
        from review r where r.subject_id = ${eb.ref("offer.sellerId")} and r.hidden_reason is null
      )`.as("reviews"),
    ])
    .execute();
  const strength = (row: (typeof rows)[number]) =>
    row.checks.length + row.authority.length + (row.liveVideoAt ? 1 : 0) + (row.siteVisit ? 1 : 0);
  const fresh = (row: (typeof rows)[number]) => row.availabilityConfirmedAt?.getTime() ?? 0;
  return rows.sort((a, b) => strength(b) - strength(a) || fresh(b) - fresh(a));
}

export async function properties(app: FastifyInstance) {
  const { db } = app;

  app.get("/properties/:id", async (request) => {
    const { id } = idParam.parse(request.params);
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
      .executeTakeFirst();
    if (!property) throw new AppError("NOT_FOUND");
    if (property.mergedInto) return { movedTo: property.mergedInto };

    const wasPublic = await db
      .selectFrom("offer")
      .where("propertyId", "=", id)
      .where("publishedAt", "is not", null)
      .select("id")
      .limit(1)
      .executeTakeFirst();
    if (!wasPublic) throw new AppError("NOT_FOUND");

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
    const keys = await db
      .selectFrom("propertyIdentity")
      .where("propertyId", "=", id)
      .where("kind", "in", ["ulpin", "rera_project"])
      .select(["kind", "key"])
      .execute();
    const set = await db.transaction().execute((trx) => rulesFor(trx, property.stateCode));

    if (offerIds.length) {
      await db
        .insertInto("offerDay")
        .values(offerIds.map((offerId) => ({ offerId, views: 1 })))
        .onConflict((conflict) => conflict.columns(["offerId", "day"]).doUpdateSet({ views: sql`offer_day.views + 1` }))
        .execute();
    }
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
      details,
      // Flat and door numbers stay private until a visit is confirmed.
      identity: {
        khasra: identity?.khasra,
        plot: identity?.plot,
        building: identity?.building,
        tower: identity?.tower,
        ulpin: keys.find((key) => key.kind === "ulpin")?.key.split("|")[1],
        reraNumber: keys.find((key) => key.kind === "rera_project")?.key.split("|")[2],
      },
      available: sellers.length > 0,
      frozen: property.status === "frozen",
      sellers,
      media,
      saved: Boolean(saved),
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

  app.get("/properties/:id/sellers", async (request) => {
    const { id } = idParam.parse(request.params);
    return { items: await sellersOf(db, id), order: ["checks_passed", "availability_confirmed"] };
  });

  app.get("/properties/:id/history", async (request) => {
    const { id } = idParam.parse(request.params);
    const [prices, events] = await Promise.all([
      db
        .selectFrom("priceHistory")
        .innerJoin("offer", "offer.id", "priceHistory.offerId")
        .where("offer.propertyId", "=", id)
        .where("offer.publishedAt", "is not", null)
        .whereRef("priceHistory.recordedAt", ">=", sql<Date>`offer.published_at - interval '1 second'`)
        .select(["offer.intent", "offer.sellerRole", "priceHistory.pricePaise", "priceHistory.recordedAt"])
        .orderBy("priceHistory.recordedAt")
        .limit(500)
        .execute(),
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

  /** Straight-line distance. A road distance needs a routing service, so it is not claimed here. */
  app.get("/properties/:id/distances", async (request) => {
    const { id } = idParam.parse(request.params);
    const own = z
      .object({ latitude: z.coerce.number().min(6).max(38), longitude: z.coerce.number().min(68).max(98) })
      .partial()
      .parse(request.query);
    const property = await db
      .selectFrom("property")
      .where("id", "=", id)
      .select(["latitude", "longitude"])
      .executeTakeFirst();
    if (!property) throw new AppError("NOT_FOUND");
    const from = [property.longitude, property.latitude] as [number, number];
    const near = await db
      .selectFrom("place")
      .where(
        sql<boolean>`point(longitude, latitude) <@ box(point(${from[0] - 0.1}, ${from[1] - 0.1}), point(${from[0] + 0.1}, ${from[1] + 0.1}))`,
      )
      .select(["kind", "nameEn", "nameHi", "latitude", "longitude", "source"])
      .limit(2000)
      .execute();
    const items = near
      .map(({ latitude, longitude, ...place }) => ({
        ...place,
        metres: Math.round(metresBetween(from, [longitude, latitude])),
      }))
      .sort((a, b) => a.metres - b.metres);
    const nearest = [...new Set(items.map((item) => item.kind))].flatMap((kind) =>
      items.filter((item) => item.kind === kind).slice(0, 3),
    );
    return {
      items: nearest,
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
    const record = await db
      .selectFrom("landRecord")
      .where("propertyId", "=", id)
      .orderBy("fetchedAt", "desc")
      .select(["source", "isCertified", "record", "fetchedAt"])
      .executeTakeFirst();
    return { record: record ?? null, certified: false };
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
