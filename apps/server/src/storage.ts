import { bySystem } from "./acting.ts";
import { type Db, sql, type Trx } from "./db.ts";
import { AppError } from "./errors.ts";
import { disk } from "./files.ts";
import { notify } from "./notify.ts";
import { settings } from "./settings.ts";

/** What an account stores: every file that was not refused or taken down, and what an open upload has promised. */
async function counted(db: Db | Trx, accountId: string): Promise<number> {
  const { rows } = await sql<{ bytes: number }>`
    select (
      -- A photo that staff took counts for them. Asked apart, so that each half has its index.
      coalesce((select sum(m.bytes) from media m join offer o on o.id = m.offer_id
        where o.seller_id = ${accountId} and m.added_by is null and m.state <> 'rejected'), 0)
      + coalesce((select sum(bytes) from media where added_by = ${accountId} and state <> 'rejected'), 0)
      + coalesce((select sum(bytes) from document where account_id = ${accountId} and state <> 'rejected'), 0)
    )::float8 as bytes`.execute(db);
  return rows[0]!.bytes;
}

async function mostFor(db: Db | Trx, accountId: string): Promise<number> {
  const { rows } = await sql`
    select 1 from verification
    where account_id = ${accountId} and kind = 'identity' and result = 'passed'
      and revoked_at is null and (expires_at is null or expires_at > now())
    limit 1`.execute(db);
  return rows.length ? settings.storage.checkedBytes : settings.storage.bytes;
}

/** Run as the account itself or by the worker: the row rules hide other people's papers. */
export const storageOf = bySystem(storedBy);
async function storedBy(db: Db | Trx, accountId: string): Promise<{ bytes: number; most: number }> {
  return { bytes: await counted(db, accountId), most: await mostFor(db, accountId) };
}

/** Sets the saved sum right again. The same rule about who may run it. */
export const recountStorage = bySystem(countAgain);
async function countAgain(trx: Trx, accountId: string): Promise<void> {
  const bytes = await counted(trx, accountId);
  await sql`update account_storage set bytes = ${bytes} where account_id = ${accountId}`.execute(trx);
}

/** For changes by someone else, who cannot see all files of the account. */
export const addStored = bySystem(add);
async function add(trx: Trx, accountId: string, bytes: number): Promise<void> {
  await sql`update account_storage set bytes = greatest(0, bytes + ${bytes}) where account_id = ${accountId}`.execute(
    trx,
  );
}

/** Books room for a new upload, in the transaction that creates its row and before it does. */
export const reserve = bySystem(takeRoom);
async function takeRoom(trx: Trx, accountId: string, bytes: number): Promise<void> {
  // The update locks the row, so two uploads at once cannot both take the last room.
  const { rows } = await sql<{ today: number }>`
    insert into account_storage as s (account_id) values (${accountId})
    on conflict (account_id) do update set account_id = s.account_id
    returning (case when s.day = current_date then s.day_bytes else 0 end)::float8 as today`.execute(trx);
  const used = await counted(trx, accountId);
  if (used + bytes > (await mostFor(trx, accountId))) throw new AppError("ACCOUNT_FULL");
  const today = rows[0]!.today + bytes;
  if (today > settings.storage.perDay) throw new AppError("TOO_MANY");
  await sql`
    update account_storage set bytes = ${used + bytes}, day = current_date, day_bytes = ${today}
    where account_id = ${accountId}`.execute(trx);
}

/** Refuses new uploads while the disk is nearly full, and tells the administrators once a day. */
export async function ensureRoom(db: Db): Promise<void> {
  if ((await disk.freeShare()) >= settings.freeDiskShare) return;
  await tellAdministrators(db);
  throw new AppError("TRY_LATER", { extra: { retryAfter: 3600 } });
}

const tellAdministrators = bySystem((db: Db) =>
  db.transaction().execute(async (trx) => {
    const admins = await trx.selectFrom("accountRole").where("role", "=", "admin").select("accountId").execute();
    const day = new Date().toISOString().slice(0, 10);
    for (const { accountId } of admins) await notify(trx, accountId, "security", "disk_low", `disk:${day}`);
  }),
);
