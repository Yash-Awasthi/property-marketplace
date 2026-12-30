import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam } from "../../http.ts";
import { announce } from "../../live.ts";
import { evaluateOffer, loadOffer, refuseUnlawful, setStatus } from "../../publishing.ts";
import { lookAtPrice } from "../../trust.ts";
import { fullOffer, OPEN, ownOffer, paise } from "./shared.ts";

const room = z.strictObject({
  /** People in one room. */
  sharing: z.int().min(1).max(12),
  /** For one bed and one month. */
  pricePaise: paise.min(100),
  depositPaise: paise,
  freeBeds: z.int().min(0).max(500),
});
type Room = z.infer<typeof room>;

const rooms = z.strictObject({
  rooms: z
    .array(room)
    .min(1)
    .max(12)
    .refine((list) => new Set(list.map(({ sharing }) => sharing)).size === list.length, {
      message: "Name each kind of room once",
      params: { code: "wrong_choice" },
    }),
});

/** The offer has the price of the cheapest free bed, which search and cards show. */
const cheapest = (list: Room[]) => {
  const free = list.filter(({ freeBeds }) => freeBeds > 0);
  return (free.length ? free : list).toSorted(
    (a, b) => a.pricePaise - b.pricePaise || a.depositPaise - b.depositPaise,
  )[0]!;
};

async function saveRooms(trx: Trx, id: string, list: Room[]) {
  await trx.deleteFrom("pgRoom").where("offerId", "=", id).execute();
  await trx
    .insertInto("pgRoom")
    .values(list.map((one) => ({ ...one, offerId: id })))
    .execute();
}

export function roomRoutes(app: FastifyInstance) {
  app.put("/offers/:id/rooms", async (request) => {
    const { id } = idParam.parse(request.params);
    const { rooms: list } = rooms.parse(request.body);
    return change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      const before = (await loadOffer(trx, id))!;
      if (before.type !== "pg" || !(OPEN as readonly string[]).includes(offer.status)) throw new AppError("WRONG_STEP");
      if (offer.status !== "draft") {
        // The law about a deposit holds for every room, not only for the one with the lowest price.
        for (const { pricePaise, depositPaise } of list) {
          await refuseUnlawful(trx, { ...before, pricePaise, depositPaise });
        }
      }
      await saveRooms(trx, id, list);
      const { pricePaise, depositPaise } = cheapest(list);
      await trx
        .updateTable("offer")
        .set((eb) => ({
          pricePaise,
          depositPaise,
          // A bed has one price for everything, and it can be taken from today unless the operator says otherwise.
          maintenancePaise: sql<number>`coalesce(maintenance_paise, 0)`,
          availableFrom: sql<string>`coalesce(available_from, (now() at time zone 'Asia/Kolkata')::date)`,
          updatedAt: now,
          version: eb("version", "+", 1),
        }))
        .where("id", "=", id)
        .execute();
      const free = list.some(({ freeBeds }) => freeBeds > 0);
      if (offer.status === "live" && !free) await setStatus(trx, id, "paused", "full");
      else if (offer.status === "paused" && offer.closedReason === "full" && free) {
        await trx.updateTable("offer").set({ availabilityConfirmedAt: now }).where("id", "=", id).execute();
        await setStatus(trx, id, "checking");
      }
      if (offer.status !== "draft") {
        await evaluateOffer(trx, id);
        if (pricePaise !== offer.pricePaise) {
          await lookAtPrice(trx, id);
          await announce(trx, {
            type: "offer.changed",
            property: offer.propertyId,
            data: { offerId: id, pricePaise },
          });
        }
      }
      return fullOffer(trx, person, id);
    });
  });
}
