import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { asAccount, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { evaluateOffer } from "../../publishing.ts";
import { approvePrice, reason, refuseOwnCase } from "./shared.ts";

const MOST = 100;

interface Unit {
  offerId: string;
  propertyId: string;
  sellerId: string;
  typedAddress: string;
  type: string;
  intent: string;
  pricePaise: number;
  areaSqft: number;
  bedrooms: number | null;
  photos: number;
  photo: unknown;
  /** Checks that have not passed, apart from the approval. */
  open: string[];
  /** Of the case as it is now, so that a later change is noticed. */
  mark: string | null;
}

/** The listings of one uploaded file that wait for approval. */
const waitingOf = async (trx: Trx, importId: string) => {
  const { rows } = await asSystem(() =>
    sql<Unit>`
      select o.id as offer_id, o.property_id, o.seller_id, p.typed_address, p.type, o.intent, o.price_paise, p.area_sqft, p.bedrooms,
        encode(c.evidence, 'hex') as mark,
        (select count(*)::int from media m where m.offer_id = o.id and m.kind = 'photo' and m.state = 'ready') as photos,
        (select m.variants from media m where m.offer_id = o.id and m.kind = 'photo' and m.state = 'ready' order by m.position, m.id limit 1) as photo,
        array(select x.kind from offer_check x where x.offer_id = o.id and x.kind <> 'approval' and x.result <> 'passed' order by x.kind) as open
      from listing_import_row r join offer o on o.id = r.offer_id join property p on p.id = o.property_id
        join offer_check c on c.offer_id = o.id and c.kind = 'approval'
      where r.import_id = ${importId} and o.status = 'checking' and c.result = 'pending' and c.reason = 'to_approve' and c.decided_by is null
      order by r.line`.execute(trx),
  );
  return rows;
};

/** A society or building that came in one file is looked at on one page. */
export function uploads(app: FastifyInstance) {
  app.get("/staff/uploads/:id", async (request) => {
    const person = staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    return asAccount(app.db, person.id, async (trx) => {
      const items = await waitingOf(trx, id);
      if (!items.length) throw new AppError("NOT_FOUND");
      const seller = await trx
        .selectFrom("account")
        .where("id", "=", items[0]!.sellerId)
        .select("displayName")
        .executeTakeFirstOrThrow();
      return { seller: seller.displayName, most: MOST, items: items.map(({ sellerId: _sellerId, ...item }) => item) };
    });
  });

  /** Only listings that lack nothing but this yes. What changed since the page was opened is refused as a whole. */
  app.post("/staff/uploads/:id/approve", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z
      .strictObject({
        reason,
        offers: z
          .array(z.strictObject({ offerId: z.uuid(), mark: z.string().max(100).nullable() }))
          .min(1)
          .max(MOST),
      })
      .parse(request.body);
    return change(request, async (trx, person) => {
      const ids = body.offers.map((offer) => offer.offerId).sort();
      await trx.selectFrom("offer").where("id", "in", ids).select("id").orderBy("id").forUpdate().execute();
      const waiting = await waitingOf(trx, id);
      for (const { offerId, mark } of body.offers) {
        const unit = waiting.find((one) => one.offerId === offerId);
        if (!unit || unit.mark !== mark) throw new AppError("CHANGED");
        if (unit.open.length) throw new AppError("WRONG_STEP");
        await refuseOwnCase(trx, person, unit.sellerId, unit.propertyId);
        await approvePrice(trx, offerId);
        await trx
          .updateTable("offerCheck")
          .set({ result: "passed", reason: body.reason, decidedBy: person.id, decidedAt: now, updatedAt: now })
          .where("offerId", "=", offerId)
          .where("kind", "=", "approval")
          .execute();
        await audit(trx, person.id, "offer.check.approval", { type: "offer", id: offerId }, body.reason, {
          result: "passed",
          upload: id,
        });
        await evaluateOffer(trx, offerId);
      }
      return { approved: ids.length };
    });
  });
}
