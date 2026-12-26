import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { asAccount, now, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, type Person, staff } from "../../http.ts";
import { differencesOf, foundShape, landSupplier } from "../../land-record-supplier.ts";
import { LAND } from "../../settings.ts";
import { refuseClaimed } from "../staff.ts";

/** A new record takes the place of the open case, so it waits while a colleague holds that. */
async function refuseHeld(trx: Trx, person: Person, propertyId: string) {
  const open = await trx
    .selectFrom("landRecord")
    .where("propertyId", "=", propertyId)
    .where("differences", "is not", null)
    .where("lookedAt", "is", null)
    .select("id")
    .execute();
  for (const { id } of open) await refuseClaimed(trx, person, "land-records", id);
}

export function landRecord(app: FastifyInstance) {
  app.post("/staff/properties/:id/land-record", async (request, reply) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z
      .object({ source: z.string().trim().min(3).max(200), record: z.record(z.string().max(60), z.string().max(500)) })
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const property = await trx.selectFrom("property").where("id", "=", id).select("id").executeTakeFirst();
      if (!property) throw new AppError("NOT_FOUND");
      await refuseHeld(trx, person, id);
      const row = await trx
        .insertInto("landRecord")
        .values({ propertyId: id, source: body.source, record: JSON.stringify(body.record) })
        .returning(["id", "fetchedAt"])
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "land_record.add", { type: "property", id }, body.source);
      return row;
    });
    return reply.status(201).send(saved);
  });

  app.post("/staff/properties/:id/land-record/ask", async (request) => {
    const person = staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const { by } = z.object({ by: z.enum(["khasra", "ulpin"]) }).parse(request.body);
    const from = landSupplier.get();
    if (!from) throw new AppError("SWITCHED_OFF");

    const property = await asAccount(app.db, person.id, async (trx) => {
      await refuseHeld(trx, person, id);
      return trx
        .selectFrom("property")
        .innerJoin("locality", "locality.id", "property.localityId")
        .where("property.id", "=", id)
        .select((eb) => [
          "property.type",
          "property.stateCode",
          "property.areaSqft",
          "property.details",
          "locality.officialCode",
          eb
            .selectFrom("propertyIdentity")
            .whereRef("propertyId", "=", "property.id")
            .where("kind", "=", "ulpin")
            .select("key")
            .limit(1)
            .as("ulpinKey"),
        ])
        .executeTakeFirst();
    });
    if (!property) throw new AppError("NOT_FOUND");
    const details = property.details as {
      identity?: { khasra?: string };
      landUse?: string;
      partOfKhasra?: boolean;
    };
    const number = by === "ulpin" ? property.ulpinKey?.split("|")[1] : details.identity?.khasra;
    if (!number) {
      throw new AppError("BAD_REQUEST", {
        fields: { by: "The property has no number of this kind" },
        problems: { by: { code: "wrong_choice" } },
      });
    }

    // Outside any transaction: the answer may take seconds.
    const answer = await landSupplier.ask(foundShape, (signal) =>
      from.find({ stateCode: property.stateCode, villageCode: property.officialCode, by, number }, signal),
    );
    if (!answer) return { outcome: "down" };
    if (!answer.records.length) return { outcome: "none" };

    const differences = differencesOf(answer.records, {
      land: LAND.has(property.type),
      farmland: property.type === "farmland",
      areaSqft: property.areaSqft,
      partOfKhasra: Boolean(details.partOfKhasra),
      landUse: details.landUse ?? null,
    });
    await change(request, async (trx, reviewer) => {
      await trx
        .insertInto("landRecord")
        .values(
          answer.records.map((found, index) => ({
            propertyId: id,
            source: found.source,
            isCertified: found.certified,
            recordedOn: found.recordedOn,
            askedWith: by,
            supplier: from.name,
            record: JSON.stringify(
              Object.fromEntries(
                Object.entries({
                  khasra: found.khasra,
                  ulpin: found.ulpin,
                  areaSqft: found.areaSqft,
                  landUse: found.landUse,
                }).flatMap(([name, value]) => (value == null ? [] : [[name, String(value)]])),
              ),
            ),
            // With more than one record there is one case, and no record is compared by itself.
            differences: index === 0 ? JSON.stringify(differences) : null,
          })),
        )
        .execute();
      await audit(trx, reviewer.id, "land_record.ask", { type: "property", id }, null, { by });
    });
    return { outcome: "saved", records: answer.records.length, differences };
  });

  /** The reviewer has seen the difference. The listing is changed, if at all, the usual way. */
  app.post("/staff/land-records/:id", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason: z.string().trim().min(5).max(1000) }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("landRecord")
        .where("id", "=", id)
        .where("differences", "is not", null)
        .where("lookedAt", "is", null)
        .select("propertyId")
        .forUpdate()
        .executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      const own = await trx
        .selectFrom("offer")
        .where("propertyId", "=", row.propertyId)
        .where("sellerId", "=", person.id)
        .select("id")
        .limit(1)
        .executeTakeFirst();
      if (own) throw new AppError("NOT_ALLOWED");
      await trx.updateTable("landRecord").set({ lookedBy: person.id, lookedAt: now }).where("id", "=", id).execute();
      await audit(trx, person.id, "land_record.looked", { type: "property", id: row.propertyId }, body.reason);
      return { id };
    });
  });
}
