/** Who may publish without waiting for a person, and what still waits. */
import { asSystem, bySystem } from "./acting.ts";
import { type Db, sql, type Trx } from "./db.ts";
import type { OfferStatus } from "./db-types.ts";
import { settings, switches } from "./settings.ts";

/** Three confirmed deals and no false listing since, and the same phone and email for two weeks. */
export const trusted = bySystem(async (db: Db | Trx, accountId: string): Promise<boolean> => {
  const { rows } = await sql<{ yes: boolean }>`
select trusted_seller(${accountId}, ${settings.approval.newContactDays}) as yes`.execute(db);
  return rows[0]!.yes;
});

/** What changes on a public listing waits for a reviewer, and what was approved stays. */
export async function changeWaits(
  db: Db | Trx,
  offer: { sellerId: string; publishedAt: Date | null; status: OfferStatus },
): Promise<boolean> {
  if (!switches.approval || !offer.publishedAt || offer.status === "draft") return false;
  return !(await trusted(db, offer.sellerId));
}

/** A false listing takes the trust away, and a person looks again at what was public without waiting. */
export async function loseTrust(
  trx: Trx,
  complaint: { subjectType: string; subjectId: string | null; category: string },
) {
  if (!["fraud", "fake_listing", "already_sold", "wrong_details", "false_photo"].includes(complaint.category)) return;
  await asSystem(() =>
    sql`update offer_check c set reason = 'trust_lost', updated_at = now() from offer o
      where o.id = c.offer_id and c.kind = 'approval' and c.reason in ('verified_seller', 'sampled') and o.status = 'live'
        and o.seller_id in (select ${complaint.subjectId}::uuid union select seller_id from offer where id = ${complaint.subjectId}
          union select f.seller_id from media m join offer f on f.id = m.offer_id where m.id = ${complaint.subjectId})`.execute(
      trx,
    ),
  );
}

/** A step of more than a fifth from the approved price is a case for a person. The listing stays public. */
export async function lookAtPrice(trx: Trx, offerId: string) {
  if (!switches.approval) return;
  await asSystem(() =>
    sql`with jump as (
        select id, seller_id, price_paise as price, approved_price_paise as approved from offer
        where id = ${offerId} and published_at is not null
          and abs(price_paise - approved_price_paise) > approved_price_paise * ${settings.approval.pricePercent}::int / 100
      ), told as (
        insert into fraud_signal (kind, account_id, offer_id, details, fingerprint)
        select 'price_jump', seller_id, id, jsonb_build_object('fromPaise', approved, 'pricePaise', price), 'price_jump|' || id || '|' || price
        from jump on conflict (fingerprint) do nothing)
      update offer set approved_price_paise = jump.price from jump where offer.id = jump.id`.execute(trx),
  );
}
