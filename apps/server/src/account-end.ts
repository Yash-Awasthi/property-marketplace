/**
 * The end of an account. The request hides everything at once. The files and words go when the
 * days to cancel are over, except what a hold or a case in retention.ts still needs.
 */
import { type Db, now, sql, type Trx } from "./db.ts";
import { move, remove } from "./files.ts";
import { notify } from "./notify.ts";
import { sellerChanged } from "./public-change.ts";
import { evaluateSeller, setStatus } from "./publishing.ts";
import { RULES } from "./retention.ts";
import { type AfterCommit, AWAY, addressesOf, edge, quickly, removeMedia, settleSoon } from "./take-down.ts";

async function mediaOf(trx: Trx, accountId: string) {
  const { rows } = await sql<{ id: string }>`
    select m.id from media m join offer o on o.id = m.offer_id
    where o.seller_id = ${accountId} or m.added_by = ${accountId} order by m.id`.execute(trx);
  return rows.map((row) => row.id);
}

/** A property page stays only while another seller has an approved offer there. */
async function closePages(trx: Trx, accountId: string) {
  await sql`update property p set public_until = now()
    where p.id in (select property_id from offer where seller_id = ${accountId})
      and not exists (select 1 from offer o where o.property_id = p.id and o.seller_id <> ${accountId} and o.status = 'live')`.execute(
    trx,
  );
  await sellerChanged(trx, accountId);
}

/** Call after delete_after is set, in the same transaction. */
export async function hideAccount(trx: Trx, accountId: string): Promise<AfterCommit> {
  await evaluateSeller(trx, accountId);
  await closePages(trx, accountId);
  return hideFiles(trx, accountId);
}

async function hideFiles(trx: Trx, accountId: string): Promise<AfterCommit> {
  const media = await mediaOf(trx, accountId);
  const addresses: string[] = [];
  for (const id of media) {
    const own = await addressesFor(trx, [id]);
    await settleSoon(trx, id, own);
    addresses.push(...own);
  }
  return async () => {
    for (const id of media) await quickly(() => move(`public/${id}`, `${AWAY}/${id}`));
    if (addresses.length) await edge.purge(addresses).catch(console.error);
  };
}

async function addressesFor(trx: Trx, ids: string[]) {
  if (!ids.length) return [];
  const rows = await trx.selectFrom("media").where("id", "in", ids).select(["variants", "publicKey"]).execute();
  return rows.flatMap(addressesOf);
}

const stays = async (trx: Trx, accountId: string) =>
  Boolean(
    await trx
      .selectFrom("account")
      .where("id", "=", accountId)
      .where("deleteAfter", "is", null)
      .select("id")
      .forUpdate()
      .executeTakeFirst(),
  );

/** The person signed in again, which cleared delete_after. Whoever asked once more since then leaves after all. */
async function keep(db: Db, requestId: string, accountId: string): Promise<void> {
  const media = await db
    .transaction()
    .execute(async (trx) => ((await stays(trx, accountId)) ? mediaOf(trx, accountId) : null));
  if (!media) return;
  for (const id of media) await move(`${AWAY}/${id}`, `public/${id}`);
  const again = await db.transaction().execute(async (trx) => {
    if (!(await stays(trx, accountId))) return hideFiles(trx, accountId);
    await sql`update property set public_until = null
      where id in (select property_id from offer where seller_id = ${accountId})`.execute(trx);
    await evaluateSeller(trx, accountId);
    await sellerChanged(trx, accountId);
    await trx.updateTable("dataRequest").set({ completedAt: now }).where("id", "=", requestId).execute();
    await notify(trx, accountId, "security", "deletion_cancelled", `kept:${requestId}`, {});
  });
  await again?.();
}

/** The number of a banned person is not free again when the account ends, or deleting it would end the ban. */
async function keepBanned(trx: Trx, hashes: (Buffer | null)[]): Promise<void> {
  for (const hash of hashes) {
    if (!hash) continue;
    await sql`insert into banned_contact (contact_hash, ends_at) values (${hash}, now() + interval '1 year')
      on conflict (contact_hash) do update set ends_at = excluded.ends_at`.execute(trx);
  }
}

/** What a hold on the offer keeps goes out of public reach, and ends with the offer's period. */
async function removeFiles(trx: Trx, accountId: string): Promise<AfterCommit> {
  const held = RULES.media;
  if ("keep" in held) throw new Error("media has a period");
  const offerHeld = held.parts.at(-1)!.held!;
  const { rows } = await sql<{ id: string; held: boolean }>`
    select r.id, ${offerHeld} as held from media r join offer o on o.id = r.offer_id
    where o.seller_id = ${accountId} or r.added_by = ${accountId} order by r.id`.execute(trx);
  const work: AfterCommit[] = [];
  for (const { id, held } of rows) {
    if (!held) work.push(await removeMedia(trx, id));
    else {
      await trx
        .updateTable("media")
        .set({ state: "rejected", rejectedReason: "account_deleted", hiddenUntil: null })
        .where("id", "=", id)
        .where((eb) => eb.or([eb("rejectedReason", "is", null), eb("rejectedReason", "=", "hidden_by_staff")]))
        .execute();
      const addresses = await addressesFor(trx, [id]);
      await settleSoon(trx, id, addresses);
      work.push(async () => {
        await quickly(async () => {
          for (const folder of ["public", "hidden"]) await move(`${folder}/${id}`, `held/${id}`);
        });
        if (addresses.length) await edge.purge(addresses).catch(console.error);
      });
    }
  }
  const left = new Set(await mediaOf(trx, accountId));
  return async () => {
    for (const run of work) await run();
    for (const { id } of rows) {
      if (left.has(id)) await move(`${AWAY}/${id}`, `held/${id}`);
      else await remove(`${AWAY}/${id}`);
    }
  };
}

async function removeRows(trx: Trx, accountId: string): Promise<void> {
  const words = RULES.offer;
  if ("keep" in words) throw new Error("offer has a period");
  await sql`update offer r set description = ''
    where r.seller_id = ${accountId} and not ${words.parts[0]!.held!}`.execute(trx);
  await sql`delete from account_block where ${accountId} in (blocker_id, blocked_id)`.execute(trx);
  for (const table of ["notification_choice", "push_subscription", "comparison_item", "state_interest"]) {
    await sql`delete from ${sql.table(table)} where account_id = ${accountId}`.execute(trx);
  }
  for (const table of ["passkey", "saved_property", "saved_search", "contact_change"]) {
    await sql`delete from ${sql.table(table)} where account_id = ${accountId} and not is_held(account_id)`.execute(trx);
  }
  await sql`delete from account_storage where account_id = ${accountId}`.execute(trx);
}

async function end(db: Db, accountId: string): Promise<void> {
  const files = await db.transaction().execute(async (trx) => {
    // A sign-in at this moment wins.
    const due = await trx
      .selectFrom("account")
      .where("id", "=", accountId)
      .where("status", "!=", "deleted")
      .where("deleteAfter", "<=", now)
      .select(["status", "phoneHash", "emailHash"])
      .forUpdate()
      .executeTakeFirst();
    if (!due) return null;
    if (due.status === "suspended") await keepBanned(trx, [due.phoneHash, due.emailHash]);
    const offers = await trx
      .selectFrom("offer")
      .where("sellerId", "=", accountId)
      .where("status", "in", ["draft", "checking", "live", "paused"])
      .select("id")
      .execute();
    for (const { id } of offers) await setStatus(trx, id, "closed", "account deleted");
    await closePages(trx, accountId);
    const media = await removeFiles(trx, accountId);
    await removeRows(trx, accountId);
    const copies = await trx
      .selectFrom("dataRequest")
      .where("accountId", "=", accountId)
      .where("fileKey", "is not", null)
      .select("fileKey")
      .execute();
    await trx.updateTable("dataRequest").set({ fileKey: null }).where("accountId", "=", accountId).execute();
    await trx
      .updateTable("dataRequest")
      .set({ completedAt: now })
      .where("accountId", "=", accountId)
      .where("kind", "in", ["delete", "download"])
      .where("completedAt", "is", null)
      .execute();
    await trx.updateTable("session").set({ revokedAt: now }).where("accountId", "=", accountId).execute();
    await trx
      .updateTable("account")
      // The number is free to be used again. The encrypted copy stays for the year the law asks.
      .set({
        status: "deleted",
        deletedAt: now,
        deleteAfter: null,
        displayName: "Deleted user",
        phoneHash: null,
        emailHash: null,
        homeDistrictId: null,
      })
      .where("id", "=", accountId)
      .execute();
    return async () => {
      await media();
      for (const { fileKey } of copies) await remove(fileKey!);
    };
  });
  await files?.();
}

/** Brings back what was cancelled and finishes what is due. One account that fails does not stop the others. */
export async function endAccounts(db: Db): Promise<void> {
  const open = await db
    .selectFrom("dataRequest")
    .innerJoin("account", "account.id", "dataRequest.accountId")
    .where("dataRequest.kind", "=", "delete")
    .where("dataRequest.completedAt", "is", null)
    .where("account.status", "!=", "deleted")
    .where("account.deleteAfter", "is", null)
    .select(["dataRequest.id", "dataRequest.accountId"])
    .execute();
  const due = await db
    .selectFrom("account")
    .where("status", "!=", "deleted")
    .where("deleteAfter", "<=", now)
    .select("id")
    .execute();
  const work = [
    ...open.map((row) => () => keep(db, row.id, row.accountId)),
    ...due.map((row) => () => end(db, row.id)),
  ];
  const failures: unknown[] = [];
  for (const run of work) await run().catch((error) => failures.push(error));
  if (failures.length) throw new AggregateError(failures, `${failures.length} accounts failed`);
}
