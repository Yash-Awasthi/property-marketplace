/**
 * Copies the files of the folder to the shared store. A file counts only when what the store gives
 * back has the same hash. Nothing in the folder is changed, so it can be stopped and started again.
 */
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Readable } from "node:stream";
import pg from "pg";
import { HELD, MARKER } from "./file-hold.ts";
import { MOVED, publicAddress } from "./files.ts";
import { folderStore, isMissing, type Store } from "./object-store.ts";

const PASSES = 3;
const BATCH = 500;
/** Marks of the folder itself, and files that were never finished. */
const skip = (key: string) =>
  key.startsWith(`${HELD}/`) || [MARKER, MOVED].includes(key) || /^\.ready-|\.(new|part)$/.test(key);

async function hashOf(source: Readable): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of source) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

/** Null when it is not there. */
const hashIn = (store: Store, key: string) =>
  store
    .open(key)
    .then(hashOf)
    .catch((error) => {
      if (isMissing(error)) return null;
      throw error;
    });

type Outcome = "copied" | "same" | "differs" | "failed" | "gone";

async function moveOne(folder: string, to: Store, key: string): Promise<Outcome> {
  const from = folderStore(folder);
  const hash = await hashIn(from, key);
  if (!hash) return "gone";
  const there = await hashIn(to, key);
  // What the store holds was written after the change to it, so it is the newer one.
  if (there) return there === hash ? "same" : "differs";
  await to.put(key, { path: join(folder, key) });
  const proven = (await hashIn(to, key)) === hash;
  // Moved or removed on the site while it was copied: the copy must not bring it back.
  const still = (await hashIn(from, key)) !== null;
  if (proven && still) return "copied";
  await to.remove(key);
  return still ? "failed" : "gone";
}

async function pass(folder: string, to: Store) {
  const done = { files: 0, copied: 0, same: 0, differs: 0, failed: 0, gone: 0 };
  for await (const { key } of folderStore(folder).list()) {
    if (skip(key)) continue;
    done.files++;
    done[
      await moveOne(folder, to, key).catch((error) => {
        console.error(`not moved: ${key}: ${error.message}`);
        return "failed" as const;
      })
    ]++;
  }
  return done;
}

interface Row {
  id: string;
  variants: { url: string }[];
  publicKey: string | null;
}

/** Pictures of every seller: run with the owner's connection only. */
async function moveAddressesOfAll(ownerUrl: string, to: Store): Promise<number> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  let changed = 0;
  try {
    for (let after = "00000000-0000-0000-0000-000000000000"; ; ) {
      const { rows } = await client.query<Row>(
        `select id, variants, public_key as "publicKey" from media
         where id > $1 and (public_key like '/v1/files/%' or variants::text like '%"/v1/files/%')
         order by id limit ${BATCH}`,
        [after],
      );
      if (!rows.length) return changed;
      after = rows.at(-1)!.id;
      for (const row of rows) {
        const stored = new Set<string>();
        for (const folder of ["public", "hidden", "held", "leaving"]) {
          for await (const { key } of to.list(`${folder}/${row.id}/`)) stored.add(key.slice(key.lastIndexOf("/") + 1));
        }
        const names = [...row.variants.map(({ url }) => url), ...(row.publicKey ? [row.publicKey] : [])].map((url) =>
          url.slice(url.lastIndexOf("/") + 1),
        );
        if (!names.every((name) => stored.has(name))) continue;
        const edge = (url: string) => publicAddress(row.id, url.slice(url.lastIndexOf("/") + 1));
        const { rowCount } = await client.query(
          "update media set variants = $2, public_key = $3 where id = $1 and variants = $4",
          [
            row.id,
            JSON.stringify(row.variants.map((copy) => ({ ...copy, url: edge(copy.url) }))),
            row.publicKey && edge(row.publicKey),
            JSON.stringify(row.variants),
          ],
        );
        changed += rowCount ?? 0;
      }
    }
  } finally {
    await client.end();
  }
}

/** Without `ownerUrl` only the files are copied, and the addresses of the pictures stay. */
export async function moveFiles(ownerUrl: string | null, folder: string, to: Store) {
  let done = await pass(folder, to);
  let copied = done.copied;
  // A file that moved behind the look is found by the next one.
  for (let count = 1; count < PASSES && done.copied + done.gone > 0; count++) {
    done = await pass(folder, to);
    copied += done.copied;
  }
  const finished = !done.failed && !done.copied && !done.gone;
  const addresses = ownerUrl ? await moveAddressesOfAll(ownerUrl, to) : 0;
  if (finished) await writeFile(join(folder, MOVED), new Date().toISOString());
  return { ...done, copied, same: Math.max(0, done.files - copied - done.differs - done.failed), addresses, finished };
}
