import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { type Db, now, type Trx } from "../../db.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { change, staff } from "../../http.ts";
import { limit } from "../../limits.ts";
import { countPageFault } from "../../metrics.ts";
import { company } from "../../payment-company.ts";
import { phones } from "../../phone-calls.ts";
import { settings, switches } from "../../settings.ts";

const FEATURES = ["advertising", "advert_sides", "advert_banner", "advert_popup"] as const;
type Feature = (typeof FEATURES)[number];

export async function isOn(db: Db | Trx, feature: Feature): Promise<boolean> {
  const row = await db.selectFrom("productSetting").where("name", "=", feature).select("enabled").executeTakeFirst();
  return row?.enabled ?? false;
}

/** Where adverts may stand now: beside the page, in it, and in a window on the first page. */
export async function advertPlaces(db: Db | Trx) {
  const rows = await db.selectFrom("productSetting").where("enabled", "=", true).select("name").execute();
  const on = (name: Feature) => rows.some((row) => row.name === "advertising") && rows.some((row) => row.name === name);
  return { sides: on("advert_sides"), banner: on("advert_banner"), popup: on("advert_popup") };
}

/** The first day on which listings are paid for, or null. */
export async function feeStart(db: Db | Trx): Promise<Date | null> {
  const row = await db
    .selectFrom("productSetting")
    .where("name", "=", "listing_fee")
    .select(["enabled", "startsAt"])
    .executeTakeFirst();
  return row?.enabled ? row.startsAt : null;
}

export async function needOn(db: Db | Trx, feature: Feature) {
  if (!(await isOn(db, feature))) throw new AppError("SWITCHED_OFF");
}

export function features(app: FastifyInstance) {
  const { db } = app;

  /** Said by the website for a fault in a browser. It is only counted; the website keeps the line. */
  app.post("/page-faults", { config: { who: "anyone" } }, async (_request, reply) => {
    await limit(db, "page-faults", 600, 600);
    countPageFault();
    return reply.status(204).send();
  });

  // The same for everybody, and asked on every page.
  app.get("/features", async (_request, reply) =>
    reply.header("cache-control", "public, max-age=300").send({
      advertising: await isOn(db, "advertising"),
      advertPlaces: await advertPlaces(db),
      advertPrices: { viewPaise: settings.localAdverts.viewPaise, clickPaise: settings.localAdverts.clickPaise },
      listingFee: await feeStart(db),
      maskedCalls: !!phones.get(),
      payments: switches.payments && !!company(),
      bulkImport: switches.bulkImport,
      partners: switches.partners,
      convertMedia: switches.convertMedia,
      scans: switches.scans,
      landRecords: switches.landRecords,
      registeredPrices: switches.registeredPrices,
      travelTime: switches.travelTime,
      pushKey: env.PUSH_PUBLIC_KEY ?? null,
      pgForWhom: switches.pgForWhom,
      care: {
        email: env.CARE_EMAIL ?? null,
        phone: env.CARE_PHONE ?? null,
        officer: env.GRIEVANCE_OFFICER || null,
        from: settings.care.fromHour,
        to: settings.care.toHour,
      },
      publicPlace: { version: settings.publicPlaceText, ...settings.publicPlaceWords[settings.publicPlaceText] },
    }),
  );

  app.put("/staff/features/:name", async (request) => {
    staff(request, "admin");
    const { name } = z.object({ name: z.enum(FEATURES) }).parse(request.params);
    const body = z.object({ enabled: z.boolean(), reason: z.string().trim().min(5).max(500) }).parse(request.body);
    return change(request, async (trx, person) => {
      await trx
        .updateTable("productSetting")
        .set({ enabled: body.enabled, changedBy: person.id, changedAt: now })
        .where("name", "=", name)
        .execute();
      await audit(
        trx,
        person.id,
        `feature.${body.enabled ? "on" : "off"}`,
        { type: "feature", id: null },
        body.reason,
        { name },
      );
      return { name, enabled: body.enabled };
    });
  });
}
