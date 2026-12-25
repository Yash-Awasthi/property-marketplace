import pg from "pg";
import { decrypt, decryptFile, encrypt, encryptFile, keyedHash, needsNewKey } from "./crypto.ts";
import { load, replace } from "./files.ts";
import { StoreDown } from "./object-store.ts";
import { PARTNER_KEY_SHOWN } from "./partner-events.ts";
import { settings } from "./settings.ts";

const BATCH = 500;

/** One damaged value must not stop all the others. It is counted and left as it is. */
function attempt<T>(open: () => T): T | null {
  try {
    return open();
  } catch {
    return null;
  }
}

/**
 * Writes contacts, secrets of offices, papers and data copies again with the current keys. Values already done are skipped,
 * so it can be stopped at any time and started again. The site may stay open.
 */
export async function rotate(ownerUrl: string) {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  const done = { contacts: 0, papers: 0, missing: 0, unreadable: 0 };
  try {
    // A request to an owner that is over keeps no hash, so it does not hold an old key back.
    await client.query(
      `update authority set owner_contact_hash = null
       where owner_contact_hash is not null and coalesce(ends_at, created_at + make_interval(days => $1)) <= now()`,
      [settings.ownerRequests.endDays],
    );
    for (const [table, id, encrypted, hash] of [
      ["account", "id", "phone_encrypted", "phone_hash"],
      ["account", "id", "email_encrypted", "email_hash"],
      ["nominee", "account_id", "contact_encrypted", null],
      ["professional", "id", "contact_encrypted", null],
      ["contact_change", "id", "new_encrypted", "new_hash"],
      ["partner_address", "id", "secret_encrypted", null],
      ["organisation_sign_in", "organisation_id", "secret_encrypted", null],
    ] as const) {
      for (let after = "00000000-0000-0000-0000-000000000000"; ; ) {
        const { rows } = await client.query(
          `select ${id} as id, ${encrypted} as data, ${hash ?? "null"} as hash from ${table}
           where ${encrypted} is not null and ${id} > $1 order by ${id} limit ${BATCH}`,
          [after],
        );
        if (!rows.length) break;
        after = rows.at(-1).id;
        for (const row of rows) {
          const plain = attempt(() => decrypt(row.data));
          if (plain === null) {
            done.unreadable++;
            continue;
          }
          const newHash = hash && row.hash ? keyedHash(plain) : null;
          if (!needsNewKey(row.data) && (!newHash || newHash.equals(row.hash))) continue;
          // Skips a value that changed in the meantime. It already has the new key.
          const { rowCount } = await client.query(
            `update ${table} set ${encrypted} = $2${newHash ? `, ${hash} = $4` : ""} where ${id} = $1 and ${encrypted} = $3`,
            newHash ? [row.id, encrypt(plain), row.data, newHash] : [row.id, encrypt(plain), row.data],
          );
          done.contacts += rowCount ?? 0;
        }
      }
    }
    for (let after = "00000000-0000-0000-0000-000000000000"; ; ) {
      // Papers, also refused ones that are kept for a case, and the open copies that people asked of their data.
      const { rows } = await client.query(
        `select id, storage_key from (
           select id, storage_key from document
             where state = 'ready' or (state = 'rejected' and (held_for_case is not null or is_held(account_id)))
           union all select id, file_key from data_request where file_key is not null) f
         where id > $1 order by id limit ${BATCH}`,
        [after],
      );
      if (!rows.length) break;
      after = rows.at(-1).id;
      for (const row of rows) {
        const data = await load(row.storage_key).catch((error) => {
          if (error instanceof StoreDown) throw error;
          return null;
        });
        if (!data) {
          done.missing++;
          continue;
        }
        if (!needsNewKey(data)) continue;
        const plain = attempt(() => decryptFile(data));
        if (!plain) {
          done.unreadable++;
          continue;
        }
        await replace(row.storage_key, encryptFile(plain));
        done.papers++;
      }
    }
    return done;
  } finally {
    await client.end();
  }
}

/** The keys of offices that still depend on a key for hashes. Only their use changes them, so nothing here can. */
export async function partnerKeysLeft(ownerUrl: string): Promise<number> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    const { rows } = await client.query(
      `select count(*)::int as n from partner_key
       where ended_at is null and ends_at > now() and length(shown) < $1`,
      [PARTNER_KEY_SHOWN],
    );
    return rows[0].n;
  } finally {
    await client.end();
  }
}
