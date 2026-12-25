import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { type Db, now, type Trx } from "../../db.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { change, staff } from "../../http.ts";
import { company } from "../../payment-company.ts";
import { phones } from "../../phone-calls.ts";
import { switches } from "../../settings.ts";

const FEATURES = ["platform_fee", "advertising"] as const;
type Feature = (typeof FEATURES)[number];

export async function isOn(db: Db | Trx, feature: Feature): Promise<boolean> {
  const row = await db.selectFrom("productSetting").where("name", "=", feature).select("enabled").executeTakeFirst();
  return row?.enabled ?? false;
}

export async function needOn(db: Db | Trx, feature: Feature) {
  if (!(await isOn(db, feature))) throw new AppError("SWITCHED_OFF");
}

export function features(app: FastifyInstance) {
  const { db } = app;

  app.get("/features", async () => ({
    platformFee: await isOn(db, "platform_fee"),
    advertising: await isOn(db, "advertising"),
    maskedCalls: !!phones.get(),
    payments: switches.payments && !!company(),
    projects: switches.projects,
    offices: switches.organisations,
    bulkImport: switches.bulkImport,
    leads: switches.leads,
    placeReviews: switches.placeReviews,
    partners: switches.partners,
    convertMedia: switches.convertMedia,
    scans: switches.scans,
    recentlySeen: switches.recentlySeen,
    landRecords: switches.landRecords,
    registeredPrices: switches.registeredPrices,
    travelTime: switches.travelTime,
    pushKey: env.PUSH_PUBLIC_KEY ?? null,
  }));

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
