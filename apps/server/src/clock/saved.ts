import { type Db, type RawBuilder, sql } from "../db.ts";
import { notify } from "../notify.ts";
import { BATCH } from "./shared.ts";

/** A change of less than this is no news. Several small ones add up. */
const LEAST_DROP = 0.01;
/** A higher price or the end of all offers counts as known only when it has stood for a day. */
const SETTLED = sql`interval '1 day'`;

interface Row {
  accountId: string;
  propertyId: string;
  knownLowPaise: number | null;
  knownState: string | null;
  knownSale: number | null;
  knownRent: number | null;
  saleLow: number | null;
  rentLow: number | null;
  settled: boolean;
  /** Whether the person may and wants to be told. */
  tells: boolean;
}

/**
 * What is known: "gone", "sale" or "rent" with the lowest price beside it, or "sale,rent:" and the lowest rent when
 * the property is offered for both. The price beside it is then that of the sale.
 */
const known = (sale: number | null, rent: number | null) => {
  if (sale !== null && rent !== null) return { knownState: `sale,rent:${rent}`, knownLowPaise: sale };
  if (sale !== null) return { knownState: "sale", knownLowPaise: sale };
  return rent !== null ? { knownState: "rent", knownLowPaise: rent } : { knownState: "gone" };
};

/** A lower or first price counts at once, a higher one or its end only when it has stood. */
function next(before: number | null, low: number | null, settled: boolean): number | null {
  if (before === null) return low;
  if (low === null || low > before) return settled ? low : before;
  return low < before * (1 - LEAST_DROP) ? low : before;
}

/** The lowest price of one intent is news, or has to be written down. */
const differs = (low: RawBuilder<unknown>, before: RawBuilder<unknown>) => sql`(
  (${low} is not null and ${before} is null) or ${low} < ${before} * (1 - ${LEAST_DROP}::float8)
  or (n.settled and (${low} > ${before} or (${low} is null and ${before} is not null))))`;

/**
 * Tells people about a lower price or a new offer of a property they saved. Each row keeps what its owner last
 * knew, so a price that goes up and comes down again in one day says nothing.
 */
export async function tellSavedChanges(db: Db): Promise<void> {
  const { rows } = await sql<Row>`
    select s.account_id, s.property_id, s.known_low_paise, s.known_state, k.known_sale, k.known_rent,
      n.sale_low, n.rent_low, n.settled,
      p.status = 'open' and a.status = 'active' and a.delete_after is null and coalesce(
        (select given from consent c where c.account_id = s.account_id and c.purpose = 'alerts' order by recorded_at desc limit 1), false
      ) as tells
    from saved_property s
    join property p on p.id = s.property_id
    join account a on a.id = s.account_id
    cross join lateral (
      select
        min(o.price_paise) filter (where o.status = 'live' and o.intent = 'sale') as sale_low,
        min(o.price_paise) filter (where o.status = 'live' and o.intent = 'rent') as rent_low,
        coalesce(max(o.updated_at) < now() - ${SETTLED}, true) as settled
      from offer o where o.property_id = s.property_id
    ) n
    cross join lateral (
      select case when s.known_state like 'sale%' then s.known_low_paise end as known_sale,
        case when s.known_state = 'rent' then s.known_low_paise
          when s.known_state like 'sale,rent:%' then split_part(s.known_state, ':', 2)::bigint end as known_rent
    ) k
    where (s.known_state is null or s.property_id in (select property_id from offer where updated_at > now() - interval '3 days'))
      and (s.known_state is null or ${differs(sql`n.sale_low`, sql`k.known_sale`)} or ${differs(sql`n.rent_low`, sql`k.known_rent`)})
    order by s.property_id, s.account_id
    limit ${BATCH}`.execute(db);
  for (const row of rows) {
    const { accountId, propertyId, knownSale, knownRent } = row;
    const sale = next(knownSale, row.saleLow, row.settled);
    const rent = next(knownRent, row.rentLow, row.settled);
    const back = row.knownState === "gone" && (sale !== null || rent !== null);
    const lower = (now: number | null, before: number | null) => now !== null && before !== null && now < before;
    const cheaper = lower(sale, knownSale) || lower(rent, knownRent);
    const added =
      (knownSale === null && knownRent !== null && sale !== null) ||
      (knownRent === null && knownSale !== null && rent !== null);
    await db.transaction().execute(async (trx) => {
      const mine = await trx
        .updateTable("savedProperty")
        .set(known(sale, rent))
        .where("accountId", "=", accountId)
        .where("propertyId", "=", propertyId)
        .where(sql<boolean>`known_state is not distinct from ${row.knownState}`)
        .where(sql<boolean>`known_low_paise is not distinct from ${row.knownLowPaise}::bigint`)
        .returning("propertyId")
        .executeTakeFirst();
      if (!mine || !row.tells || !(back || cheaper || added)) return;
      const day = new Date().toISOString().slice(0, 10);
      for (const template of [back && "saved_back", cheaper && "saved_cheaper", added && "saved_added"] as const)
        if (template)
          await notify(trx, accountId, "alerts", template, `${template}:${propertyId}:${day}`, { propertyId });
    });
  }
}
