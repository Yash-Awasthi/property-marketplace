import { type Db, sql } from "./db.ts";
import type { DB } from "./db-types.ts";
import { identityKeys, type PropertyInput } from "./matching.ts";
import { searchKeys } from "./place-file.ts";

/**
 * The sounds of places as `searchKeys` gives them now, so a new rule for spelling holds for every place at once.
 * Property keys saved before names.ts read ँ like ं, and च and छ like "ch", get the new one beside the old:
 * after a merge that may be the key of another record. The search rows are built again by themselves.
 */
export async function renewNameKeys(db: Db): Promise<void> {
  const { rows: places } = await sql<{ id: string; names: (string | null)[]; keys: string }>`
    select id, array[name_en, name_hi] || aliases as names, search_keys as keys from locality
    `.execute(db);
  for (const { id, names, keys } of places) {
    const renewed = searchKeys(names);
    if (renewed !== keys) await db.updateTable("locality").set({ searchKeys: renewed }).where("id", "=", id).execute();
  }

  const { rows: properties } = await sql<
    Pick<PropertyInput, "type" | "identity"> & { id: string; officialCode: string; stateCode: string }
  >`
    select p.id, p.type, p.details -> 'identity' as identity, l.official_code, l.state_code
    from property p join locality l on l.id = p.locality_id
    where p.status <> 'merged' and p.type in ('home', 'building', 'flat', 'commercial_unit')
      and concat_ws(' ', p.details #>> '{identity,building}', p.details #>> '{identity,street}') ~ '[ँचछ]'`.execute(db);
  for (const { id, officialCode, stateCode, ...facts } of properties) {
    const keys = identityKeys({ details: {}, ...facts } as PropertyInput, { officialCode, stateCode });
    await db
      .insertInto("propertyIdentity")
      .values(keys.map((key) => ({ ...key, propertyId: id }) as DB["propertyIdentity"]))
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }
}
