/** Buying, renewing and giving back the places of listings. */
import { bySystem } from "./acting.ts";
import { lock, now, sql, type Trx } from "./db.ts";
import { AppError } from "./errors.ts";
import {
  feeTax,
  giveByHand,
  keptPlace,
  priceAt,
  runDays,
  shareOf,
  sponsoredBeside,
  sponsoredNow,
  sponsoredUntil,
  type Tier,
} from "./fees.ts";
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
const days = (from: Date, to: Date, round = Math.ceil) => Math.max(0, round((to.getTime() - from.getTime()) / DAY));
const lockFees = (trx: Trx, accountId: string) => lock(trx, `fees|${accountId}`);

interface Place {
  id: string;
  offerId: string | null;
  priceId: string;
  paidUntil: Date | null;
  sponsoredUntil: Date | null;
  /** False when its listing is free now. */
  costs: boolean;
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
      select t.id, t.offer_id, f.id as price_id, f.tiers, f.sponsored_paise::float8 as sponsored_paise, p.typed_address,
        o.id is null or fee_costs(o.property_id, o.intent, o.price_paise, now()) as costs,
        t.paid_until + coalesce(now() - t.stopped_at, interval '0') as paid_until,
        ${sponsoredUntil} + coalesce(now() - t.stopped_at, interval '0') as sponsored_until
      from fee_place t left join offer o on o.id = t.offer_id and o.status in ('checking', 'live', 'paused')
        left join offer any_offer on any_offer.id = t.offer_id left join property p on p.id = any_offer.property_id
        -- An open listing is paid at the price of today, and a place without one at its own.
        join fee_price f on f.id = coalesce((select id from fee_price_of(o.property_id, o.intent, o.price_paise)), t.price_id)
      where t.ended_at is null and ${keptPlace} and (t.account_id = ${accountId} or t.organisation_id in (
        select organisation_id from organisation_member where account_id = ${accountId} and left_at is null))
      order by t.created_at, t.id`.execute(trx);
    const own = new Map(places.map((place) => [place.id, place]));
    const at = new Date();
    const lapsed = new Date(at.getTime() - graceDays * DAY);
    const from = (place: Place) => (place.paidUntil && place.paidUntil > lapsed ? place.paidUntil : at);
    /** Paid days on which the place is not sponsored yet. */
    const plain = (place: Place) => {
      const had = place.sponsoredUntil && place.sponsoredUntil > at ? place.sponsoredUntil : at;
      return place.paidUntil ? days(had, place.paidUntil, Math.round) : 0;
    };

    const asked = wishes
      .filter((wish) => wish.placeId && !wish.onlyExtra)
      .map((wish) => {
        const place = own.get(wish.placeId!);
        if (!place) throw new AppError("NOT_FOUND");
        if (!place.paidUntil || !place.costs) throw new AppError("WRONG_STEP");
        return { wish, place };
      })
      .sort((a, b) => places.indexOf(a.place) - places.indexOf(b.place));
    const first = asked.length ? Math.min(...asked.map(({ place }) => from(place).getTime())) : 0;
    const target = first ? new Date(first + period * DAY) : null;
    // One that lasts so long already needs no more days, only the extra where that was asked for.
    const longer = asked.filter(({ place }) => days(from(place), target!, Math.floor) > 0);
    const renewed = new Set(longer.map(({ place }) => place.id));
    const extras = [
      ...wishes.filter((one) => one.onlyExtra),
      ...asked
        .filter(({ wish, place }) => !renewed.has(place.id) && wish.sponsored && plain(place) > 0)
        .map(({ wish }) => wish),
    ];
    const kept = places.filter((place) => !renewed.has(place.id) && (!place.paidUntil || place.paidUntil > lapsed));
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
      const length = days(from(place), target!, Math.floor);
      const full = priceAt(place.tiers, count) + (wish.sponsored ? place.sponsoredPaise : 0);
      lines.push({
        offerId: place.offerId,
        placeId: place.id,
        typedAddress: place.typedAddress,
        sponsored: wish.sponsored,
        onlyExtra: false,
        days: length,
        paise: shareOf(full, length) + (wish.sponsored ? shareOf(place.sponsoredPaise, plain(place)) : 0),
        priceId: place.priceId,
        others: null,
      });
    }
    for (const wish of extras) {
      const place = own.get(wish.placeId ?? "");
      if (!place) throw new AppError("NOT_FOUND");
      const length = plain(place);
      if (!length || !place.offerId || !place.costs) throw new AppError("WRONG_STEP");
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
          exists (select 1 from fee_place t where t.offer_id = o.id and t.ended_at is null and ${keptPlace}) as placed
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
      const until = line.placeId ? own.get(line.placeId)?.sponsoredUntil : null;
      const had = until && until > at;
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
        priceId: line.priceId,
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
  await sql`update fee_line l set sponsored_before = ${sponsoredUntil} from fee_place t
    where l.order_id = ${orderId} and t.id = l.place_id and ${sponsoredNow}`.execute(trx);
  // Days follow the end of the old ones while the listing was still shown for it, and else begin now.
  const { rows } = await sql<{ offerId: string | null }>`
    update fee_place t set sponsored = l.sponsored or l.sponsored_before is not null,
      sponsored_until = case when not l.sponsored then l.sponsored_before end,
      price_id = case when l.only_extra then t.price_id else coalesce(l.price_id, t.price_id) end,
      days_waiting = case when t.started_at is null then t.days_waiting + l.days else 0 end,
      moves = case when l.only_extra then t.moves else 0 end,
      called_at = null,
      paid_until = case when l.only_extra or t.started_at is null then t.paid_until
        when t.stopped_at is not null or t.paid_until > now() - make_interval(days => ${settings.fees.graceDays}) then t.paid_until + make_interval(days => l.days)
        else now() + make_interval(days => l.days) end
    from fee_line l where l.order_id = ${orderId} and l.place_id = t.id returning t.offer_id`.execute(trx);
  for (const { offerId } of rows) {
    if (!offerId) continue;
    await runDays(trx, offerId);
    await evaluateOffer(trx, offerId);
  }
  return true;
});

interface Back {
  orderId: string;
  paymentId: string;
  paise: number;
}

/** What was paid for a place and can go back: of the last `hours`, or all of it. */
async function paidFor(trx: Trx, placeId: string, hours: number | null): Promise<Back[]> {
  const { rows } = await sql<Back>`
    select * from (
      select l.order_id, p.id as payment_id, least(l.total_paise, p.amount_paise
        - coalesce((select sum(amount_paise) from refund r where r.payment_id = p.id), 0))::float8 as paise
      from fee_line l join fee_order f on f.id = l.order_id join payment p on p.fee_order_id = l.order_id
      where l.place_id = ${placeId} and l.refunded_at is null and f.begun_at is not null and p.status = 'paid' and p.second_of is null
        and (${hours}::int is null or p.paid_at > now() - make_interval(hours => ${hours}::int))) x
    where x.paise >= 100`.execute(trx);
  return rows;
}

/** Takes the days of these orders off a place. It ends when none are left. */
async function takeBack(trx: Trx, placeId: string, orders: string[], propertyId: string | null) {
  const { rows } = await sql<{ offerId: string | null; stays: boolean }>`
    with gone as (
      update fee_line l set refunded_at = now(), refunded_property = ${propertyId}::uuid from fee_order f
      where l.place_id = ${placeId} and l.order_id = any(${orders}::uuid[]) and l.refunded_at is null and f.id = l.order_id
      returning l.days, l.only_extra, l.sponsored_before, f.begun_at
    ), took as (
      select coalesce(sum(days) filter (where not only_extra), 0)::int as days, min(begun_at) as begun,
        (array_agg(sponsored_before order by begun_at))[1] as before from gone having count(*) > 0
    ), later as (
      select coalesce(bool_or(l.sponsored), false) as sponsored from took join fee_order f on f.begun_at > took.begun
        join fee_line l on l.order_id = f.id and l.place_id = ${placeId} and l.refunded_at is null and l.order_id <> all(${orders}::uuid[])
    )
    update fee_place t set days_waiting = greatest(0, t.days_waiting - took.days), paid_until = t.paid_until - make_interval(days => took.days),
      sponsored = case when later.sponsored then t.sponsored else took.before is not null end,
      sponsored_until = case when later.sponsored then t.sponsored_until - make_interval(days => took.days) else took.before end,
      ended_at = case when t.days_waiting <= took.days
        and coalesce(t.paid_until - make_interval(days => took.days) <= coalesce(t.stopped_at, now()), true) then now() end
    from took, later where t.id = ${placeId} and t.ended_at is null returning t.offer_id, t.ended_at is null as stays`.execute(
    trx,
  );
  if (rows[0]?.offerId) await evaluateOffer(trx, rows[0].offerId);
  return rows[0]?.stays ?? false;
}

/**
 * Gives money back: all of it at any time before the listing was public, and then what was paid in the last two days,
 * once for one property. Days that were paid before stay.
 */
export const endPlace = bySystem(async (trx: Trx, accountId: string, placeId: string) => {
  await lockFees(trx, accountId);
  const { rows } = await sql<{ propertyId: string | null; started: boolean; again: boolean }>`
    select o.property_id, t.started_at is not null as started, exists (select 1 from fee_line l join fee_place x on x.id = l.place_id
      where x.account_id = t.account_id and l.refunded_property = o.property_id) as again
    from fee_place t left join offer o on o.id = t.offer_id
    where t.id = ${placeId} and t.account_id = ${accountId} and t.ended_at is null for update of t`.execute(trx);
  const place = rows[0];
  if (!place) throw new AppError("NOT_FOUND");
  if (place.started && place.again) throw new AppError("ONLY_ONCE");
  const back = await paidFor(trx, placeId, place.started ? settings.fees.refundHours : null);
  if (!back.length) throw new AppError("WRONG_STEP");
  const orders = back.map((one) => one.orderId);
  return { back, stays: await takeBack(trx, placeId, orders, place.started ? place.propertyId : null) };
});

/** The listing was removed before it was ever shown, so its place costs nothing. */
export const endUnshown = bySystem(async (trx: Trx, placeId: string): Promise<Back[]> => {
  const { rows } =
    await sql`select 1 from fee_place where id = ${placeId} and ended_at is null and started_at is null for update`.execute(
      trx,
    );
  if (!rows.length) return [];
  const back = await paidFor(trx, placeId, null);
  await takeBack(
    trx,
    placeId,
    back.map((one) => one.orderId),
    null,
  );
  await sql`update fee_place set ended_at = now() where id = ${placeId} and ended_at is null`.execute(trx);
  return back;
});

/** Staff gave all of an order's money back, so the days it paid for end. */
export const endPaidPlaces = bySystem(async (trx: Trx, paymentId: string) => {
  const { rows } = await sql<{ orderId: string; placeId: string }>`
    select l.order_id, l.place_id from payment p join fee_order f on f.id = p.fee_order_id join fee_line l on l.order_id = f.id
    where p.id = ${paymentId} and p.second_of is null and l.refunded_at is null and f.begun_at is not null
      and p.amount_paise = (select sum(amount_paise) from refund r where r.payment_id = p.id and r.status <> 'failed')
    order by l.place_id`.execute(trx);
  for (const { orderId, placeId } of rows) await takeBack(trx, placeId, [orderId], null);
});

/** Gives a place to another listing of the seller. */
export const movePlace = bySystem(async (trx: Trx, accountId: string, placeId: string, offerId: string) => {
  await lockFees(trx, accountId);
  const before = await giveByHand(trx, accountId, placeId, offerId);
  if (before) await evaluateOffer(trx, before);
  await evaluateOffer(trx, offerId);
});
