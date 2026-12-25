import { type Db, sql } from "../db.ts";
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
  state: "sale" | "rent" | "gone";
  low: number | null;
  settled: boolean;
  /** Whether the person may and wants to be told. */
  tells: boolean;
}

/**
 * Tells people about a lower price or a new offer of a property they saved. Each row keeps what its owner last
 * knew, so a price that goes up and comes down again in one day says nothing.
 */
export async function tellSavedChanges(db: Db): Promise<void> {
  const { rows } = await sql<Row>`
    select s.account_id, s.property_id, s.known_low_paise, s.known_state, n.state,
      case n.state when 'sale' then n.sale_low when 'rent' then n.rent_low end as low, n.settled,
      p.status = 'open' and a.status = 'active' and a.delete_after is null and coalesce(
        (select given from consent c where c.account_id = s.account_id and c.purpose = 'alerts' order by recorded_at desc limit 1), false
      ) as tells
    from saved_property s
    join property p on p.id = s.property_id
    join account a on a.id = s.account_id
    cross join lateral (
      select
        case when bool_or(o.status = 'live' and o.intent = 'sale') then 'sale' when bool_or(o.status = 'live') then 'rent' else 'gone' end as state,
        min(o.price_paise) filter (where o.status = 'live' and o.intent = 'sale') as sale_low,
        min(o.price_paise) filter (where o.status = 'live' and o.intent = 'rent') as rent_low,
        coalesce(max(o.updated_at) < now() - ${SETTLED}, true) as settled
      from offer o where o.property_id = s.property_id
    ) n
    where (s.known_state is null or s.property_id in (select property_id from offer where updated_at > now() - interval '3 days'))
      and (s.known_state is null
        or (n.state <> s.known_state and (n.settled or s.known_state = 'gone'))
        or (n.state = s.known_state and n.state <> 'gone' and (
          case n.state when 'sale' then n.sale_low else n.rent_low end < s.known_low_paise * (1 - ${LEAST_DROP}::float8)
          or (n.settled and case n.state when 'sale' then n.sale_low else n.rent_low end > s.known_low_paise)
        )))
    order by s.property_id, s.account_id
    limit ${BATCH}`.execute(db);
  for (const row of rows) {
    const { accountId, propertyId, state, low } = row;
    const back = row.knownState === "gone" && state !== "gone";
    const cheaper = state === row.knownState && low !== null && low < (row.knownLowPaise ?? 0);
    await db.transaction().execute(async (trx) => {
      const mine = await trx
        .updateTable("savedProperty")
        .set({ knownState: state, ...(low !== null && { knownLowPaise: low }) })
        .where("accountId", "=", accountId)
        .where("propertyId", "=", propertyId)
        .where(sql<boolean>`known_state is not distinct from ${row.knownState}`)
        .where(sql<boolean>`known_low_paise is not distinct from ${row.knownLowPaise}::bigint`)
        .returning("propertyId")
        .executeTakeFirst();
      if (!mine || !row.tells || !(back || cheaper)) return;
      const day = new Date().toISOString().slice(0, 10);
      const template = back ? "saved_back" : "saved_cheaper";
      await notify(trx, accountId, "alerts", template, `${template}:${propertyId}:${day}`, { propertyId });
    });
  }
}
