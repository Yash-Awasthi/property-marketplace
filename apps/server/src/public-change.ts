/**
 * Tells the website which kept pages are out of date. The website names them the same way
 * (apps/web/lib/server-api.ts): "property:<id>", "place:<id>", and "lists" for home, projects and prices.
 */
import { bySystem } from "./acting.ts";
import { type Db, sql, type Trx } from "./db.ts";
import { env } from "./env.ts";
import { enqueue } from "./jobs.ts";
import { copiesCaughtUp } from "./read-copy.ts";
import { switches } from "./settings.ts";

const kept = (propertyIds: string[]) =>
  env.WEB_ADDRESS.length && env.REFRESH_SECRET && switches.publicPages && propertyIds.length;
const pagesOf = (propertyIds: string[]) => [...new Set(propertyIds)].map((id) => `property:${id}`);

/**
 * Call in the transaction of the change. The job is sent only if the change is saved. It names only the pages
 * of the properties: places and lists read the prepared rows, and are told when those are new.
 */
export async function publicChanged(trx: Trx, propertyIds: string[]): Promise<void> {
  if (!kept(propertyIds)) return;
  await enqueue(trx, "pages.refresh", { names: pagesOf(propertyIds) });
}

/** Call once the rows are new. `lists`: a property appeared in the lists or left them. */
export async function rowsChanged(trx: Trx, propertyIds: string[], lists: boolean): Promise<void> {
  if (!kept(propertyIds)) return;
  // A place page counts everything below it, so every place above the property is out of date too.
  const { rows } = await sql<{ id: string }>`
    with recursive above as (
      select l.id, l.parent_id from property p join locality l on l.id in (p.area_id, p.locality_id)
        where p.id = any(${propertyIds}::uuid[])
      union
      select l.id, l.parent_id from above a join locality l on l.id = a.parent_id
    ) select id from above`.execute(trx);
  const places = rows.map((row) => `place:${row.id}`);
  await enqueue(trx, "pages.refresh", { names: [...(lists ? ["lists"] : []), ...pagesOf(propertyIds), ...places] });
}

export const offerChanged = bySystem(async (trx: Trx, offerId: string): Promise<void> => {
  const rows = await trx.selectFrom("offer").where("id", "=", offerId).select("propertyId").execute();
  await publicChanged(
    trx,
    rows.map((row) => row.propertyId),
  );
});

/** For what a seller's pages share: reviews, and the pages that close when an account ends. */
export const sellerChanged = bySystem(async (trx: Trx, sellerId: string): Promise<void> => {
  const rows = await trx
    .selectFrom("offer")
    .where("sellerId", "=", sellerId)
    .where("publishedAt", "is not", null)
    .select("propertyId")
    .distinct()
    .execute();
  await publicChanged(
    trx,
    rows.map((row) => row.propertyId),
  );
});

/**
 * Sends the names to every website server. It throws until each one has answered, so the job comes
 * again. The row "pages.refresh" of system_run has an error and the time it began while one does not:
 * that is wrong once started_at is older than settings.publicPage.goneSeconds.
 */
export async function refreshPages(db: Db, names: string[]): Promise<void> {
  if (env.READ_DATABASE_URL) await copiesCaughtUp(db);
  const failed = await Promise.all(
    env.WEB_ADDRESS.map(async (address) => {
      const reply = await fetch(new URL("/refresh", address), {
        method: "POST",
        headers: { authorization: `Bearer ${env.REFRESH_SECRET}`, "content-type": "application/json" },
        body: JSON.stringify({ names: [...new Set(names)] }),
        signal: AbortSignal.timeout(3000),
      }).catch(() => null);
      return reply?.ok ? null : address;
    }),
  ).then((all) => all.filter((address) => address !== null));
  if (!failed.length) {
    await sql`update system_run set ran_at = now(), started_at = null, error = null
      where name = 'pages.refresh' and error is not null`.execute(db);
    return;
  }
  const problem = `no answer from ${failed.join(" ")}`;
  await sql`
    insert into system_run as r (name, started_at, error) values ('pages.refresh', now(), ${problem})
    on conflict (name) do update set ran_at = now(), error = excluded.error,
      started_at = coalesce(r.started_at, now())`.execute(db);
  throw new Error(`pages.refresh: ${problem}`);
}

/** The page of a property says when one of its pictures is being checked. */
export async function pictureChanged(trx: Trx, mediaId: string): Promise<void> {
  const row = await trx
    .selectFrom("media")
    .innerJoin("offer", "offer.id", "media.offerId")
    .where("media.id", "=", mediaId)
    .select("offer.propertyId")
    .executeTakeFirst();
  if (row) await publicChanged(trx, [row.propertyId]);
}
