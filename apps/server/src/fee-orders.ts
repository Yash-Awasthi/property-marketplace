/** Buying, renewing and giving back the places of listings. */
import { bySystem } from "./acting.ts";
import { lock, now, sql, type Trx } from "./db.ts";
import { AppError } from "./errors.ts";
import { feeTax, priceAt, shareOf, sponsoredBeside, type Tier } from "./fees.ts";
import { evaluateOffer } from "./publishing.ts";
import { settings } from "./settings.ts";

export interface Wish {
  /** A listing that gets a new place. */
  offerId?: string | undefined;
  /** A place that is paid for longer, or with `onlyExtra` gets only the extra price for the days it has. */
  placeId?: string | undefined;
  sponsored: boolean;
  onlyExtra?: boolean | undefined;
}

export interface Line {
  offerId: string | null;
  placeId: string | null;
  typedAddress: string | null;
  sponsored: boolean;
  onlyExtra: boolean;
  days: number;
  /** Before tax. */
  paise: number;
  priceId: string;
  /** Who shares the places above the results, when this one is to be sponsored. */
  others: number | null;
}

const DAY = 86_400_000;
const days = (from: Date, to: Date) => Math.max(0, Math.ceil((to.getTime() - from.getTime()) / DAY));
const lockFees = (trx: Trx, accountId: string) => lock(trx, `fees|${accountId}`);

interface Place {
  id: string;
  offerId: string | null;
  priceId: string;
  paidUntil: Date | null;
  sponsored: boolean;
  tiers: Tier[];
  sponsoredPaise: number;
  typedAddress: string | null;
}

/** What a wish costs, line by line. All places of a seller end on one day, so some lines are for fewer or more days. */
export const quote = bySystem(
  async (
    trx: Trx,
    accountId: string,
    wishes: Wish[],
  ): Promise<{ lines: Line[]; total: number; taxPercent: number }> => {
    const { graceDays, days: period, shortestDays } = settings.fees;
    const { rows: places } = await sql<Place>`
      select t.id, t.offer_id, t.price_id, t.sponsored, f.tiers, f.sponsored_paise::float8 as sponsored_paise, p.typed_address,
        case when t.stopped_at is null then t.paid_until else now() + (t.paid_until - t.stopped_at) end as paid_until
      from fee_place t join fee_price f on f.id = t.price_id left join offer o on o.id = t.offer_id left join property p on p.id = o.property_id
      where t.ended_at is null and (t.days_waiting > 0 or t.paid_until > now() - make_interval(days => ${graceDays + 60}))
        and (t.account_id = ${accountId} or t.organisation_id in (select organisation_id from fee_place where account_id = ${accountId}))
      order by t.created_at, t.id`.execute(trx);
    const own = new Map(places.map((place) => [place.id, place]));
    const at = new Date();
    const lapsed = new Date(at.getTime() - graceDays * DAY);
    const from = (place: Place) => (place.paidUntil && place.paidUntil > lapsed ? place.paidUntil : at);

    const longer = wishes
      .filter((wish) => wish.placeId && !wish.onlyExtra)
      .map((wish) => {
        const place = own.get(wish.placeId!);
        if (!place) throw new AppError("NOT_FOUND");
        if (!place.paidUntil) throw new AppError("WRONG_STEP");
        return { wish, place };
      })
      .sort((a, b) => places.indexOf(a.place) - places.indexOf(b.place));
    const renewed = new Set(longer.map(({ place }) => place.id));
    const kept = places.filter((place) => !renewed.has(place.id) && (!place.paidUntil || place.paidUntil > lapsed));
    const first = longer.length ? Math.min(...longer.map(({ place }) => from(place).getTime())) : 0;
    const target = first ? new Date(first + period * DAY) : null;
    // A new place ends with the others. Too few days would be a payment of a few rupees and another one at once.
    const together =
      target ??
      kept.reduce<Date | null>(
        (last, one) => (one.paidUntil && (!last || one.paidUntil > last) ? one.paidUntil : last),
        null,
      );
    const left = together ? days(at, together) : period;
    const forNew = left < shortestDays ? left + period : left;

    let count = kept.length;
    const lines: Line[] = [];
    for (const { wish, place } of longer) {
      count++;
      const length = days(from(place), target!);
      if (!length) throw new AppError("WRONG_STEP");
      const full = priceAt(place.tiers, count) + (wish.sponsored ? place.sponsoredPaise : 0);
      lines.push({
        offerId: place.offerId,
        placeId: place.id,
        typedAddress: place.typedAddress,
        sponsored: wish.sponsored,
        onlyExtra: false,
        days: length,
        paise: shareOf(full, length),
        priceId: place.priceId,
        others: null,
      });
    }
    for (const wish of wishes.filter((one) => one.onlyExtra)) {
      const place = own.get(wish.placeId ?? "");
      if (!place) throw new AppError("NOT_FOUND");
      if (!place.paidUntil || place.paidUntil <= at || place.sponsored || !place.offerId)
        throw new AppError("WRONG_STEP");
      const length = days(at, place.paidUntil);
      lines.push({
        offerId: place.offerId,
        placeId: place.id,
        typedAddress: place.typedAddress,
        sponsored: true,
        onlyExtra: true,
        days: length,
        paise: shareOf(place.sponsoredPaise, length),
        priceId: place.priceId,
        others: null,
      });
    }
    for (const wish of wishes.filter((one) => one.offerId)) {
      const { rows } = await sql<{
        typedAddress: string;
        priceId: string;
        tiers: Tier[];
        sponsoredPaise: number;
        placed: boolean;
      }>`
        select p.typed_address, f.id as price_id, f.tiers, f.sponsored_paise::float8 as sponsored_paise,
          exists (select 1 from fee_place t where t.offer_id = o.id and t.ended_at is null and (t.days_waiting > 0 or t.started_at is not null)) as placed
        from offer o join property p on p.id = o.property_id cross join lateral fee_price_of(o.property_id, o.intent, o.price_paise) f
        where o.id = ${wish.offerId} and o.seller_id = ${accountId} and not o.claim and o.staff_hold is null
          and o.status in ('checking', 'live', 'paused') and (f.tiers -> 0 ->> 'paise')::bigint > 0`.execute(trx);
      const offer = rows[0];
      if (!offer) throw new AppError("NOT_FOUND");
      if (offer.placed) throw new AppError("WRONG_STEP");
      count++;
      lines.push({
        offerId: wish.offerId!,
        placeId: null,
        typedAddress: offer.typedAddress,
        sponsored: wish.sponsored,
        onlyExtra: false,
        days: forNew,
        paise: shareOf(priceAt(offer.tiers, count) + (wish.sponsored ? offer.sponsoredPaise : 0), forNew),
        priceId: offer.priceId,
        others: null,
      });
    }
    const wished = new Map<string, number>();
    for (const line of lines) {
      if (!line.sponsored || !line.offerId) continue;
      line.others = await sponsoredBeside(trx, line.offerId);
      const flagged = await trx
        .selectFrom("fraudSignal")
        .where("offerId", "=", line.offerId)
        .where("decidedAt", "is", null)
        .select("id")
        .limit(1)
        .executeTakeFirst();
      if (flagged) throw new AppError("WRONG_STEP");
      const together = wished.get(line.priceId) ?? 0;
      const had = line.placeId && own.get(line.placeId)?.sponsored;
      if (!had && line.others + together >= settings.fees.sponsoredMost) throw new AppError("NO_ROOM");
      wished.set(line.priceId, together + 1);
    }
    const taxPercent = feeTax();
    const net = lines.reduce((sum, line) => sum + line.paise, 0);
    return { lines, total: net + Math.round((net * taxPercent) / 100), taxPercent };
  },
);

/** One open order for a seller: a new one takes the place of one that was not paid. */
export const order = bySystem(async (trx: Trx, accountId: string, wishes: Wish[], seen: number) => {
  await lockFees(trx, accountId);
  const { lines, total, taxPercent } = await quote(trx, accountId, wishes);
  // The seller agreed to the sum on the screen, so another one is shown first.
  if (total !== seen) throw new AppError("PRICE_CHANGED", { extra: { total } });
  // A company takes no sum below one rupee.
  if (total < 100) throw new AppError("WRONG_STEP");
  await trx
    .updateTable("feeOrder")
    .set({ cancelledAt: now })
    .where("accountId", "=", accountId)
    .where("begunAt", "is", null)
    .where("cancelledAt", "is", null)
    .execute();
  const { id } = await trx
    .insertInto("feeOrder")
    .values({ accountId, taxPercent, totalPaise: total })
    .returning("id")
    .executeTakeFirstOrThrow();
  let rest = total;
  for (const [at, line] of lines.entries()) {
    let placeId = line.placeId;
    if (!placeId) {
      const offer = await trx
        .selectFrom("offer")
        .where("id", "=", line.offerId!)
        .select("organisationId")
        .executeTakeFirstOrThrow();
      // A place from an order that was never paid is used again.
      const place = await trx
        .insertInto("feePlace")
        .values({
          accountId,
          organisationId: offer.organisationId,
          offerId: line.offerId,
          priceId: line.priceId,
          sponsored: line.sponsored,
        })
        .onConflict((conflict) =>
          conflict
            .column("offerId")
            .where("endedAt", "is", null)
            .where("offerId", "is not", null)
            .doUpdateSet({ priceId: line.priceId, sponsored: line.sponsored }),
        )
        .returning("id")
        .executeTakeFirstOrThrow();
      placeId = place.id;
    }
    // The last line takes what rounding left, so the lines add up to the payment.
    const share = at === lines.length - 1 ? rest : Math.round(line.paise * (1 + taxPercent / 100));
    rest -= share;
    await trx
      .insertInto("feeLine")
      .values({
        orderId: id,
        placeId,
        days: line.days,
        sponsored: line.sponsored,
        onlyExtra: line.onlyExtra,
        totalPaise: share,
      })
      .execute();
  }
  const payment = await trx
    .insertInto("payment")
    .values({ accountId, feeOrderId: id, amountPaise: total })
    .returning(["id", "amountPaise", "status"])
    .executeTakeFirstOrThrow();
  return { id, lines, total, taxPercent, payment };
});

/** The money of an order is here. False when the order was replaced or withdrawn before. */
export const beginOrder = bySystem(async (trx: Trx, orderId: string): Promise<boolean> => {
  const found = await trx.selectFrom("feeOrder").where("id", "=", orderId).select("accountId").executeTakeFirst();
  if (!found) return false;
  await lockFees(trx, found.accountId);
  const begun = await trx
    .updateTable("feeOrder")
    .set({ begunAt: now })
    .where("id", "=", orderId)
    .where("cancelledAt", "is", null)
    .where("begunAt", "is", null)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom("feeLine")
            .innerJoin("feePlace", "feePlace.id", "feeLine.placeId")
            .whereRef("feeLine.orderId", "=", "feeOrder.id")
            .where("feePlace.endedAt", "is not", null)
            .select("feePlace.id"),
        ),
      ),
    )
    .returning("id")
    .executeTakeFirst();
  if (!begun) return false;
  // Days follow the end of the old ones while the listing was still shown for it, and else begin now.
  const { rows } = await sql<{ offerId: string | null }>`
    update fee_place t set sponsored = l.sponsored,
      days_waiting = case when t.started_at is null then t.days_waiting + l.days else 0 end,
      moves = case when l.only_extra then t.moves else 0 end,
      called_at = null,
      paid_until = case when l.only_extra or t.started_at is null then t.paid_until
        when t.stopped_at is not null or t.paid_until > now() - make_interval(days => ${settings.fees.graceDays}) then t.paid_until + make_interval(days => l.days)
        else now() + make_interval(days => l.days) end
    from fee_line l where l.order_id = ${orderId} and l.place_id = t.id returning t.offer_id`.execute(trx);
  // A listing that is public already does not go live again, so its days start here.
  await sql`update fee_place t set days_waiting = 0, started_at = now(),
      paid_until = greatest(now(), fee_start()) + make_interval(days => t.days_waiting)
    from fee_line l, offer o where l.order_id = ${orderId} and l.place_id = t.id and o.id = t.offer_id and o.status = 'live'
      and t.started_at is null and t.days_waiting > 0`.execute(trx);
  for (const { offerId } of rows) if (offerId) await evaluateOffer(trx, offerId);
  return true;
});

/**
 * Takes a place back for all of its money: at any time before its listing was public, and then within two days of a
 * payment, once for one property. Answers with what goes back on which payment.
 */
export const endPlace = bySystem(async (trx: Trx, accountId: string, placeId: string) => {
  await lockFees(trx, accountId);
  const { rows } = await sql<{
    offerId: string | null;
    propertyId: string | null;
    startedAt: Date | null;
    again: boolean;
  }>`
    select t.offer_id, o.property_id, t.started_at, exists (select 1 from fee_place x where x.account_id = t.account_id
      and x.started_at is not null and x.refunded_property = o.property_id) as again
    from fee_place t left join offer o on o.id = t.offer_id
    where t.id = ${placeId} and t.account_id = ${accountId} and t.ended_at is null for update of t`.execute(trx);
  const place = rows[0];
  if (!place) throw new AppError("NOT_FOUND");
  if (place.startedAt && place.again) throw new AppError("ONLY_ONCE");
  const { rows: back } = await sql<{ paymentId: string; paise: number }>`
    select p.id as payment_id, l.total_paise::float8 as paise from fee_line l join payment p on p.fee_order_id = l.order_id
    where l.place_id = ${placeId} and p.status = 'paid' and p.second_of is null and l.total_paise >= 100
      and (${place.startedAt === null} or p.paid_at > now() - make_interval(hours => ${settings.fees.refundHours}))`.execute(
    trx,
  );
  if (!back.length) throw new AppError("WRONG_STEP");
  await trx
    .updateTable("feePlace")
    .set({ endedAt: now, refundedProperty: place.propertyId })
    .where("id", "=", placeId)
    .execute();
  if (place.offerId) await evaluateOffer(trx, place.offerId);
  return back;
});

/** Staff gave all of an order's money back, so its places end. */
export const endPaidPlaces = bySystem(async (trx: Trx, paymentId: string) => {
  const { rows } = await sql<{ offerId: string | null }>`
    update fee_place t set ended_at = now() from fee_line l join payment p on p.fee_order_id = l.order_id
    where p.id = ${paymentId} and p.second_of is null and l.place_id = t.id and t.ended_at is null
      and p.amount_paise = (select sum(amount_paise) from refund r where r.payment_id = p.id and r.status <> 'failed')
    returning t.offer_id`.execute(trx);
  for (const { offerId } of rows) if (offerId) await evaluateOffer(trx, offerId);
});

/** Gives a place to another listing of the seller. After a sale this is free, else so many times in a period. */
export const movePlace = bySystem(async (trx: Trx, accountId: string, placeId: string, offerId: string) => {
  await lockFees(trx, accountId);
  const { rows } = await sql<{ before: string | null; free: boolean; moves: number }>`
    select t.offer_id as before, t.moves, t.offer_id is null or b.status in ('closed', 'expired', 'removed') as free
    from fee_place t join fee_price had on had.id = t.price_id left join offer b on b.id = t.offer_id
      join offer o on o.id = ${offerId} and o.seller_id = t.account_id and not o.claim and o.status in ('checking', 'live', 'paused')
      cross join lateral fee_price_of(o.property_id, o.intent, o.price_paise) asked
    where t.id = ${placeId} and t.account_id = ${accountId} and t.ended_at is null and (t.days_waiting > 0 or t.paid_until > now())
      and (had.tiers -> 0 ->> 'paise')::bigint >= (asked.tiers -> 0 ->> 'paise')::bigint
    for update of t`.execute(trx);
  const place = rows[0];
  if (!place) throw new AppError("NOT_FOUND");
  if (!place.free && place.moves >= settings.fees.moves) throw new AppError("ONLY_ONCE");
  const taken =
    await sql`select 1 from fee_place where offer_id = ${offerId} and ended_at is null and (days_waiting > 0 or paid_until > now())`.execute(
      trx,
    );
  if (taken.rows.length) throw new AppError("WRONG_STEP");
  await sql`update fee_place set ended_at = now(), offer_id = null where offer_id = ${offerId} and ended_at is null`.execute(
    trx,
  );
  await sql`update fee_place set offer_id = ${offerId}, stopped_at = null, moves = moves + ${place.free ? 0 : 1}::int where id = ${placeId}`.execute(
    trx,
  );
  await sql`update fee_place t set days_waiting = 0, started_at = now(), paid_until = greatest(now(), fee_start()) + make_interval(days => t.days_waiting)
    from offer o where t.id = ${placeId} and o.id = t.offer_id and o.status = 'live' and t.started_at is null`.execute(
    trx,
  );
  if (place.before) await evaluateOffer(trx, place.before);
  await evaluateOffer(trx, offerId);
});
