import { rename, writeFile } from "node:fs/promises";
import pg from "pg";
import { decrypt, decryptFile, encrypt, encryptFile, keyedHash, needsNewKey } from "./crypto.ts";
import { load, pathOf } from "./files.ts";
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
 * Writes contacts and papers again with the current keys. Values already done are skipped,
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
      const { rows } = await client.query(
        `select id, storage_key from document where state = 'ready' and id > $1 order by id limit ${BATCH}`,
        [after],
      );
      if (!rows.length) break;
      after = rows.at(-1).id;
      for (const row of rows) {
        const data = await load(row.storage_key).catch(() => null);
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
        const path = pathOf(row.storage_key);
        // Replaced in one step, so a power cut leaves the old file or the new one.
        await writeFile(`${path}.new`, encryptFile(plain), { flush: true });
        await rename(`${path}.new`, path);
        done.papers++;
      }
    }
    return done;
  } finally {
    await client.end();
  }
}
