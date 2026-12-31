import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { type Circle, cellsOf } from "../../advert-area.ts";
import { countAdvert, localAdverts } from "../../advert-views.ts";
import { audit } from "../../audit.ts";
import { asAccount, now, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { inTemp, publicAddress, remove, save, stores } from "../../files.ts";
import { bytesOf, change, idParam, limit, signedIn, staff } from "../../http.ts";
import { enqueue } from "../../jobs.ts";
import { addressOf } from "../../limits.ts";
import { notify } from "../../notify.ts";
import { company } from "../../payment-company.ts";
import { settings, switches } from "../../settings.ts";
import { textProblems } from "../../words.ts";
import { advertPlaces, isOn, needOn } from "./features.ts";

export const BUSINESS_KINDS = [
  "interiors",
  "painter",
  "movers",
  "cleaning",
  "pest_control",
  "electrician",
  "plumber",
  "carpenter",
  "architect",
  "building_materials",
  "furniture",
  "appliances",
  "security",
  "garden",
  "solar",
  "other",
] as const;
const PICTURE_BYTES = 10 * 2 ** 20;
/** The name of a file says its size. The website knows from the largest that the others are there (lib/advert-picture.ts). */
const PICTURES = [
  { name: "advert-480.webp", width: 480, height: 270 },
  { name: "advert-960.webp", width: 960, height: 540 },
  // The middle of the picture, as the tall boxes of a phone show it.
  { name: "advert-tall.webp", width: 800, height: 1000 },
  { name: "advert-1600.webp", width: 1600, height: 900 },
];

/** Every size of an advert's picture. The first step keeps the work small, whatever somebody sends. */
async function picturesOf(sent: Buffer) {
  const { data, info } = await sharp(sent, { limitInputPixels: 60_000_000 })
    .rotate()
    .resize({ width: 1600, height: 900, fit: "cover" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return Promise.all(
    PICTURES.map(async ({ name, width, height }) => ({
      name,
      data: await sharp(data, { raw: info }).resize({ width, height, fit: "cover" }).webp({ quality: 74 }).toBuffer(),
    })),
  );
}

/** No contact stands in the text: a click opens the one that was approved. */
const words = (least: number, most: number) =>
  z
    .string()
    .trim()
    .min(least)
    .max(most)
    .refine((text) => !textProblems(text).includes("contact_details"), {
      message: "Leave out phone numbers, emails and links",
      params: { code: "contact_in_text" },
    });

const businessInput = z.strictObject({
  name: words(2, 120),
  category: z.enum(BUSINESS_KINDS),
  about: words(10, 2000),
  website: z
    .url({ protocol: /^https$/ })
    .max(300)
    .nullable()
    .default(null),
  phone: z
    .string()
    .regex(/^\+91[1-9]\d{9}$/)
    .nullable()
    .default(null),
  place: z
    .strictObject({ latitude: z.number().min(6).max(38), longitude: z.number().min(68).max(98) })
    .nullable()
    .default(null),
});

const circles = z
  .array(
    z.strictObject({
      name: z.string().trim().min(1).max(120),
      latitude: z.number().min(6).max(38),
      longitude: z.number().min(68).max(98),
      km: z.number().min(0.5).max(settings.localAdverts.mostKm),
    }),
  )
  .min(1)
  .max(settings.localAdverts.mostAreas);

const advertInput = z
  .strictObject({
    headline: words(3, 60),
    body: words(3, 160),
    opens: z.enum(["website", "map", "phone", "whatsapp", "page"]),
    areas: circles,
    /** What is paid for. */
    pays: z.enum(["views", "clicks", "both"]),
    budgetPaise: z.int().min(100_00),
    dailyPaise: z.int().min(10_00).optional(),
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
  })
  .refine((value) => Date.parse(value.endsAt) > Date.parse(value.startsAt), "The end must be after the start")
  .refine((value) => Date.parse(value.endsAt) > Date.now(), "The end must be in the future");

const SHOWN = ["id", "name", "category", "about", "website", "phone", "latitude", "longitude"] as const;

/** Without a payment company the money is settled by hand, and an advert goes to a reviewer without a payment. */
const paysOnline = () => switches.payments && !!company();

export function localAdvertRoutes(app: FastifyInstance) {
  const { db } = app;
  if (!app.hasContentTypeParser("application/octet-stream")) {
    app.addContentTypeParser("application/octet-stream", (_request, payload, done) => done(null, payload));
  }

  app.get("/me/business", async (request) => {
    const person = signedIn(request);
    const business = await asAccount(db, person.id, (trx) =>
      trx
        .selectFrom("business")
        .where("accountId", "=", person.id)
        .select([...SHOWN, "state", "reason"])
        .executeTakeFirst(),
    );
    const { viewPaise, clickPaise, mostAreas, mostKm } = settings.localAdverts;
    return {
      open: await isOn(db, "advertising"),
      business: business ?? null,
      prices: { viewPaise, clickPaise },
      mostAreas,
      mostKm,
      videoSeconds: settings.localAdverts.videoSeconds,
      videoBytes: settings.localAdverts.videoBytes,
      payments: paysOnline(),
    };
  });

  /** Every change waits for an administrator, and until then no advert of the business is shown. */
  app.put("/me/business", { config: { who: "active" } }, async (request) => {
    const { place, ...body } = businessInput.parse(request.body);
    await needOn(db, "advertising");
    return change(request, async (trx, person) => {
      const values = {
        ...body,
        latitude: place?.latitude ?? null,
        longitude: place?.longitude ?? null,
        state: "checking" as const,
        reason: null,
        decidedBy: null,
        updatedAt: now,
      };
      return trx
        .insertInto("business")
        .values({ ...values, accountId: person.id })
        .onConflict((conflict) => conflict.column("accountId").doUpdateSet(values))
        .returning([...SHOWN, "state", "reason"])
        .executeTakeFirstOrThrow();
    });
  });

  app.post("/me/business/adverts", { config: { who: "active" } }, async (request, reply) => {
    const body = advertInput.parse(request.body);
    await needOn(db, "advertising");
    const saved = await change(request, async (trx, person) => {
      const business = await trx
        .selectFrom("business")
        .where("accountId", "=", person.id)
        .where("state", "in", ["checking", "approved"])
        .select(["id", "website", "phone", "latitude"])
        .executeTakeFirst();
      if (!business) throw new AppError("NOT_FOUND");
      const missing =
        (body.opens === "website" && !business.website) ||
        (["phone", "whatsapp"].includes(body.opens) && !business.phone) ||
        (body.opens === "map" && business.latitude === null);
      if (missing) {
        throw new AppError("BAD_REQUEST", {
          fields: { opens: "Add this to your business first" },
          problems: { opens: { code: "add_first" } },
        });
      }
      const { viewPaise, clickPaise } = settings.localAdverts;
      const campaign = await trx
        .insertInto("campaign")
        .values({
          accountId: person.id,
          businessId: business.id,
          isProject: false,
          headline: body.headline,
          body: body.body,
          opens: body.opens,
          area: JSON.stringify({ circles: body.areas }),
          cells: sql<number[]>`${cellsOf(body.areas)}::bigint[]`,
          budgetPaise: body.budgetPaise,
          dailyPaise: body.dailyPaise ?? null,
          viewPaise: body.pays === "clicks" ? 0 : viewPaise,
          clickPaise: body.pays === "views" ? null : clickPaise,
          startsAt: body.startsAt,
          endsAt: body.endsAt,
        })
        .returning(["id", "status"])
        .executeTakeFirstOrThrow();
      const payment = await trx
        .insertInto("payment")
        .values({ accountId: person.id, campaignId: campaign.id, amountPaise: body.budgetPaise })
        .returning(["id", "amountPaise", "status"])
        .executeTakeFirstOrThrow();
      return { ...campaign, payment };
    });
    return reply.status(201).send(saved);
  });

  app.post("/me/business/adverts/:id/send", { config: { who: "active" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    await needOn(db, "advertising");
    if (paysOnline()) throw new AppError("WRONG_STEP");
    // An account may not move its own advert forward. This step stands for the payment, which does.
    const row = await asSystem(() =>
      db
        .updateTable("campaign")
        .set({ status: "checking" })
        .where("id", "=", id)
        .where("accountId", "=", person.id)
        .where("businessId", "is not", null)
        .where("status", "=", "draft")
        .returning(["id", "status"])
        .executeTakeFirst(),
    );
    if (!row) throw new AppError("WRONG_STEP");
    return row;
  });

  /** One picture, while the advert is not paid. After that a new picture is a new advert. */
  app.put(
    "/me/business/adverts/:id/picture",
    { config: { who: "active" }, bodyLimit: PICTURE_BYTES },
    async (request) => {
      const { id } = idParam.parse(request.params);
      const person = signedIn(request);
      await limit(db, `advert-picture:${person.id}`, 30, 86_400);
      const draft = () =>
        asAccount(db, person.id, (trx) =>
          trx
            .selectFrom("campaign")
            .where("id", "=", id)
            .where("accountId", "=", person.id)
            .where("businessId", "is not", null)
            .where("status", "=", "draft")
            .select("picture")
            .executeTakeFirst(),
        );
      const before = await draft();
      if (!before) throw new AppError("WRONG_STEP");
      const parts: Buffer[] = [];
      let bytes = 0;
      for await (const part of request.body as AsyncIterable<Buffer>) {
        bytes += part.length;
        if (bytes > PICTURE_BYTES) throw new AppError("FILE_REFUSED", { extra: { most: PICTURE_BYTES } });
        parts.push(part);
      }
      const made = await picturesOf(Buffer.concat(parts)).catch(() => {
        throw new AppError("FILE_REFUSED");
      });
      const file = crypto.randomUUID();
      const picture = publicAddress(file, "advert-1600.webp");
      await Promise.all(made.map(({ name, data }) => save(`public/${file}/${name}`, data)));
      const saved = await asAccount(db, person.id, (trx) =>
        trx
          .updateTable("campaign")
          .set({ picture })
          .where("id", "=", id)
          .where("accountId", "=", person.id)
          .where("status", "=", "draft")
          .returning("picture")
          .executeTakeFirst(),
      );
      const old = saved ? before.picture : picture;
      if (old) await remove(`public/${old.split("/").at(-2)}`);
      if (!saved) throw new AppError("WRONG_STEP");
      return saved;
    },
  );

  /** One short video, while the advert is not paid. The worker makes it smaller, and an answer comes at once. */
  app.put("/me/business/adverts/:id/video", { config: { who: "active" } }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    await limit(db, `advert-video:${person.id}`, 10, 86_400);
    const most = settings.localAdverts.videoBytes;
    const videoId = crypto.randomUUID();
    const incoming = `incoming/${videoId}`;
    await inTemp(async (path) => {
      let bytes = 0;
      await pipeline(
        bytesOf(request),
        async function* (parts: AsyncIterable<Buffer>) {
          for await (const part of parts) {
            bytes += part.length;
            if (bytes > most) throw new AppError("FILE_REFUSED", { extra: { most } });
            yield part;
          }
        },
        createWriteStream(path),
      );
      await (stores.remote ?? stores.local).put(incoming, { path });
    });
    const saved = await asAccount(db, person.id, async (trx) => {
      const before = await trx
        .selectFrom("campaign")
        .where("id", "=", id)
        .where("accountId", "=", person.id)
        .where("businessId", "is not", null)
        .where("status", "=", "draft")
        .select("videoId")
        .forUpdate()
        .executeTakeFirst();
      if (!before) return null;
      await trx
        .updateTable("campaign")
        .set({ videoId, videoState: "checking", videoReason: null, videoAt: now })
        .where("id", "=", id)
        .execute();
      await enqueue(trx, "advert.process", { videoId });
      return before;
    }).catch(async (error) => {
      await remove(incoming);
      throw error;
    });
    if (!saved) {
      await remove(incoming);
      throw new AppError("WRONG_STEP");
    }
    if (saved.videoId) await remove(`public/${saved.videoId}`);
    return reply.status(202).send({ videoState: "checking" });
  });

  /** People who opened a listing in this area in the last seven days, as a guess for the next seven. */
  app.post("/me/business/estimate", { config: { who: "active" } }, async (request) => {
    const person = signedIn(request);
    const { areas } = z.strictObject({ areas: circles }).parse(request.body);
    await limit(db, `advert-estimate:${person.id}`, 120, 3600);
    const { rows } = await asSystem(() =>
      sql<{ views: number }>`
        select coalesce(sum(d.views), 0)::int as views from offer_day d join offer o on o.id = d.offer_id
        -- The place that everybody sees. By the pin, small circles would find one that is hidden.
        join search_row p on p.property_id = o.property_id and p.intent = o.intent
        where d.day > (now() at time zone 'Asia/Kolkata')::date - 7 and exists (
          select 1 from jsonb_to_recordset(${JSON.stringify(areas)}::jsonb) as c(latitude float8, longitude float8, km float8)
          where p.latitude between c.latitude - c.km / 111.0 and c.latitude + c.km / 111.0
            and p.longitude between c.longitude - c.km / (111.0 * cos(radians(c.latitude))) and c.longitude + c.km / (111.0 * cos(radians(c.latitude))))`.execute(
        db,
      ),
    );
    return { views: rows[0]!.views };
  });

  // For everybody ---------------------------------------------------------------

  /** By the locality and never by the pin of a property, which may be hidden. */
  app.get("/local-adverts", { config: { reads: "typing" } }, async (request) => {
    const { locality, property } = z
      .object({ locality: z.uuid().optional(), property: z.uuid().optional() })
      .parse(request.query);
    const places = await advertPlaces(db);
    if ((!locality && !property) || !(await isOn(db, "advertising"))) return { places, items: [] };
    const { rows } = await sql<{ latitude: number | null; longitude: number | null }>`
      select coalesce(l.latitude, up.latitude) as latitude, coalesce(l.longitude, up.longitude) as longitude
      from locality l left join locality up on up.id = l.parent_id
      where l.id = ${locality ? sql`${locality}::uuid` : sql`(select locality_id from property where id = ${property}::uuid)`}`.execute(
      db,
    );
    const at = rows[0];
    if (!at || at.latitude === null || at.longitude === null) return { places, items: [] };
    return { places, items: await localAdverts(db, { latitude: at.latitude, longitude: at.longitude }) };
  });

  /** What the advert opens. It is given even when the click does not count. */
  app.post("/adverts/:id/click", { config: { who: "anyone" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    const { token } = z.object({ token: z.string().regex(/^[0-9a-f]{32}$/) }).parse(request.body);
    await limit(db, `advert-seen:${addressOf(request)}`, 300, 3600);
    const row = await asSystem(() =>
      db
        .selectFrom("campaign")
        .innerJoin("business", "business.id", "campaign.businessId")
        .where("campaign.id", "=", id)
        .where("campaign.status", "=", "running")
        .where("business.state", "=", "approved")
        .select([
          "campaign.opens",
          "business.id",
          "business.website",
          "business.phone",
          "business.latitude",
          "business.longitude",
        ])
        .executeTakeFirst(),
    );
    if (!row) throw new AppError("NOT_FOUND");
    if (await isOn(db, "advertising")) await countAdvert(db, request, id, token, "click");
    const targets: Record<string, string | null> = {
      website: row.website,
      phone: row.phone && `tel:${row.phone}`,
      whatsapp: row.phone && `https://wa.me/${row.phone.slice(1)}`,
      map: `https://www.google.com/maps/search/?api=1&query=${row.latitude},${row.longitude}`,
      page: null,
    };
    return { url: targets[row.opens ?? "page"] ?? null, business: row.id };
  });

  /** Businesses with an advert that runs now. Being in this list cannot be bought apart from it. */
  app.get("/businesses", { config: { reads: "page" } }, async (request) => {
    const { category } = z.object({ category: z.enum(BUSINESS_KINDS).optional() }).parse(request.query);
    if (!(await isOn(db, "advertising"))) return { open: false, items: [] };
    const items = await asSystem(() =>
      db
        .selectFrom("business")
        .where("state", "=", "approved")
        .$if(category !== undefined, (query) => query.where("category", "=", category!))
        .where((eb) =>
          eb.exists(
            eb
              .selectFrom("campaign")
              .whereRef("campaign.businessId", "=", "business.id")
              .where("campaign.status", "=", "running")
              .where("campaign.startsAt", "<=", now)
              .where("campaign.endsAt", ">", now)
              .select("campaign.id"),
          ),
        )
        .select(["id", "name", "category", "about"])
        .orderBy("name")
        .orderBy("id")
        .limit(100)
        .execute(),
    );
    return { open: true, items };
  });

  app.get("/businesses/:id", { config: { reads: "page" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    const row = await asSystem(() =>
      db.selectFrom("business").where("id", "=", id).where("state", "=", "approved").select(SHOWN).executeTakeFirst(),
    );
    if (!row || !(await isOn(db, "advertising"))) throw new AppError("NOT_FOUND");
    return row;
  });

  // Staff -----------------------------------------------------------------------

  app.post("/staff/businesses/:id/decision", async (request) => {
    staff(request, "admin");
    const { id } = idParam.parse(request.params);
    const body = z
      .strictObject({
        approve: z.boolean(),
        reason: z.string().trim().min(5).max(500),
        /** When what was looked at was saved. A change after it needs another look. */
        seen: z.iso.datetime(),
      })
      .parse(request.body);
    return change(request, async (trx, person) => {
      const state = body.approve ? "approved" : "refused";
      const row = await trx
        .updateTable("business")
        .set({
          state,
          reason: body.approve ? null : body.reason,
          decidedBy: person.id,
          websiteSeenAt: now,
          updatedAt: now,
        })
        .where("id", "=", id)
        .where("accountId", "!=", person.id)
        .where("state", "!=", "refused")
        .where(sql<boolean>`date_trunc('milliseconds', updated_at) = ${body.seen}::timestamptz`)
        .returning(["accountId"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await audit(trx, person.id, `business.${state}`, { type: "business", id }, body.reason);
      await notify(trx, row.accountId, "offers", `business_${state}`, `business:${id}:${Date.now()}`, {
        page: "business",
      });
      return { state };
    });
  });
}

export type { Circle };
