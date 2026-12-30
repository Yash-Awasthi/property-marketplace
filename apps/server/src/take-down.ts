/**
 * The one place that decides which photo, video or model disappears. Each function
 * changes the database in the caller's transaction and returns the work on the files,
 * which the caller runs after the commit.
 */
import { type Db, sql, type Trx } from "./db.ts";
import { env } from "./env.ts";
import { AppError } from "./errors.ts";
import { move, publicAddress, remove, stores } from "./files.ts";
import { enqueue, type Jobs, sendLater } from "./jobs.ts";
import { notify } from "./notify.ts";
import { evaluateOffer } from "./publishing.ts";
import { HELD_FILES, KEPT_FILES, settings } from "./settings.ts";
import { addStored } from "./storage.ts";

export type AfterCommit = () => Promise<void>;

export const HIDDEN = "hidden_by_staff";
/** Public files of an account that waits for its end lie here, where no address reaches them. */
export const AWAY = "leaving";

/** One call to the edge. Without its settings there is no edge to tell. */
export async function callEdge(addresses: string[]): Promise<void> {
  if (!env.EDGE_PURGE_URL || !addresses.length) return;
  try {
    const reply = await fetch(env.EDGE_PURGE_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${env.EDGE_PURGE_SECRET}`, "content-type": "application/json" },
      body: JSON.stringify({ files: addresses }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!reply.ok) throw new Error(`the edge answered ${reply.status}`);
  } catch (error) {
    console.error(`edge purge failed for ${addresses.length} addresses: ${(error as Error).message}`);
    throw error;
  }
}

/** Removes copies at the edge by their addresses. A call that fails is tried again by the queue. */
export const edge = {
  purge: (addresses: string[]): Promise<void> =>
    callEdge(addresses).catch(() => sendLater("edge.purge", { addresses })),
};

/** The full addresses of the files of a picture or video, as the edge and browsers know them. */
export function addressesOf(row: { variants: unknown; publicKey: string | null }): string[] {
  const copies = (row.variants ?? []) as { url: string }[];
  const paths = [...copies.map(({ url }) => url), ...(row.publicKey ? [row.publicKey] : [])];
  return paths.map(fullAddress);
}

const fullAddress = (path: string) => (path.startsWith("/") ? env.SITE_URL + path : path);

/** The address of one public file by its key. */
export function addressOfFile(key: string): string {
  const [, id, name] = key.split("/");
  return fullAddress(publicAddress(id!, name!));
}

/** The addresses of the files in a public folder. Ask before they are removed. */
export async function addressesUnder(folder: string): Promise<string[]> {
  const found = new Set<string>();
  for (const store of [stores.remote, stores.local]) {
    if (!store) continue;
    for await (const entry of store.list(folder)) found.add(addressOfFile(entry.key));
  }
  return [...found];
}

/** Saved with the change itself, so the files follow even when the program stops behind the answer. */
export const settleSoon = (trx: Trx, mediaId: string, addresses: string[]) =>
  enqueue(trx, "files.settle", { mediaId, addresses }, { startAfter: 10 });

/** The quick move behind the answer. What fails here is done by the job that is already saved. */
export async function quickly(work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (error) {
    console.error(`files of a picture not moved, tried again: ${(error as Error).message}`);
  }
}

/** Puts the files of a picture where its row says they belong, whatever happened since. */
export async function settleFiles(db: Db, { mediaId, addresses }: Jobs["files.settle"]): Promise<void> {
  const row = await db
    .selectFrom("media")
    .where("id", "=", mediaId)
    .select([
      "state",
      "rejectedReason",
      sql<boolean>`exists (select 1 from offer o join account a on a.id in (o.seller_id, media.added_by)
        where o.id = media.offer_id and a.delete_after is not null)`.as("leaving"),
    ])
    .executeTakeFirst();
  if (!row) {
    for (const folder of FOLDERS) await remove(`${folder}/${mediaId}`);
  } else if (row.state === "ready") {
    const from = row.leaving ? ["public"] : ["hidden", AWAY];
    for (const folder of from) await move(`${folder}/${mediaId}`, `${row.leaving ? AWAY : "public"}/${mediaId}`);
  } else if (row.state === "rejected") {
    const kept = HELD_FILES.includes(row.rejectedReason ?? "");
    const to = kept ? "held" : "hidden";
    await move(`public/${mediaId}`, `${to}/${mediaId}`);
    if (kept) {
      for (const folder of ["hidden", AWAY]) await move(`${folder}/${mediaId}`, `held/${mediaId}`);
      await remove(`incoming/${mediaId}`);
    }
  }
  await callEdge(addresses);
}

/** Removes files whose rows are gone. The edge is told first, in ten seconds: a second try finds no file to name. */
export async function removeFiles({ files }: Jobs["files.remove"]): Promise<void> {
  const addresses: string[] = [];
  for (const file of files) {
    // One size of a picture, or the folder with all of them.
    if (file.startsWith("public/") && file.endsWith(".webp")) addresses.push(addressOfFile(file));
    else if (file.startsWith("public/")) addresses.push(...(await addressesUnder(file)));
  }
  if (addresses.length) await sendLater("edge.purge", { addresses });
  for (const file of files) await remove(file);
}

const FOLDERS = ["public", "hidden", "held", AWAY, "incoming"];

async function find(trx: Trx, mediaId: string) {
  const row = await trx
    .selectFrom("media")
    .innerJoin("offer", "offer.id", "media.offerId")
    .where("media.id", "=", mediaId)
    .select([
      "media.offerId",
      "media.state",
      "media.rejectedReason",
      "media.hiddenUntil",
      "media.variants",
      "media.publicKey",
      "offer.sellerId",
      sql<string>`coalesce(media.added_by, offer.seller_id)`.as("owner"),
      sql<number>`coalesce(media.bytes, 0)::float8`.as("bytes"),
      sql<boolean>`is_held(offer.seller_id)`.as("held"),
    ])
    .forUpdate("media")
    .executeTakeFirst();
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

type Found = Awaited<ReturnType<typeof find>>;

function purging(row: Pick<Found, "variants" | "publicKey">): AfterCommit {
  const addresses = addressesOf(row);
  return async () => {
    // The files are already gone here, so a failing edge must not fail the removal.
    if (addresses.length) await edge.purge(addresses).catch(console.error);
  };
}

const notCounted = async (trx: Trx, row: Found) => {
  if (row.state !== "rejected") await addStored(trx, row.owner, -row.bytes);
};

/** Takes a published file off the site. It can be brought back until the time limit ends. */
export async function hideMedia(
  trx: Trx,
  mediaId: string,
  { by, reason, days = settings.hiddenFileDays }: { by: string; reason: string; days?: number },
): Promise<AfterCommit> {
  const row = await find(trx, mediaId);
  if (row.state !== "ready") throw new AppError("WRONG_STEP");
  await trx
    .updateTable("media")
    .set({
      state: "rejected",
      rejectedReason: HIDDEN,
      hiddenReason: reason,
      hiddenBy: by,
      hiddenUntil: sql<Date>`now() + make_interval(days => ${days})`,
    })
    .where("id", "=", mediaId)
    .execute();
  await notCounted(trx, row);
  await evaluateOffer(trx, row.offerId);
  await notify(trx, row.sellerId, "offers", "photo_hidden", `hidden:${mediaId}:${Date.now()}`, {
    offerId: row.offerId,
  });
  await settleSoon(trx, mediaId, addressesOf(row));
  const purge = purging(row);
  return async () => {
    await quickly(() => move(`public/${mediaId}`, `hidden/${mediaId}`));
    await purge();
  };
}

export async function bringBackMedia(trx: Trx, mediaId: string): Promise<AfterCommit> {
  const row = await find(trx, mediaId);
  if (row.rejectedReason !== HIDDEN || !row.hiddenUntil || new Date(row.hiddenUntil) < new Date()) {
    throw new AppError("WRONG_STEP");
  }
  await trx
    .updateTable("media")
    .set({ state: "ready", rejectedReason: null, hiddenReason: null, hiddenBy: null, hiddenUntil: null })
    .where("id", "=", mediaId)
    .execute();
  await addStored(trx, row.owner, row.bytes);
  await evaluateOffer(trx, row.offerId);
  await settleSoon(trx, mediaId, addressesOf(row));
  return () => quickly(() => move(`hidden/${mediaId}`, `public/${mediaId}`));
}

/** Closed to the public and kept as evidence. A secret order looks to the seller like their own removal. */
export async function keepForOrder(trx: Trx, mediaId: string, { secret }: { secret: boolean }): Promise<AfterCommit> {
  const row = await find(trx, mediaId);
  await trx
    .updateTable("media")
    .set({ state: "rejected", rejectedReason: secret ? "kept_aside" : "removed_by_order", hiddenUntil: null })
    .where("id", "=", mediaId)
    .execute();
  await notCounted(trx, row);
  await evaluateOffer(trx, row.offerId);
  await settleSoon(trx, mediaId, addressesOf(row));
  return keptAside(mediaId, row);
}

function keptAside(mediaId: string, row: Found): AfterCommit {
  const purge = purging(row);
  return async () => {
    await quickly(async () => {
      await move(`public/${mediaId}`, `held/${mediaId}`);
      await move(`hidden/${mediaId}`, `held/${mediaId}`);
      await remove(`incoming/${mediaId}`);
    });
    await purge();
  };
}

/** Removes for good. While the seller is under a hold the file is kept aside, and nobody sees a difference. */
export async function removeMedia(trx: Trx, mediaId: string): Promise<AfterCommit> {
  const row = await find(trx, mediaId);
  if (row.held) return keepForOrder(trx, mediaId, { secret: true });
  await trx.deleteFrom("media").where("id", "=", mediaId).execute();
  await notCounted(trx, row);
  await evaluateOffer(trx, row.offerId);
  await settleSoon(trx, mediaId, addressesOf(row));
  const purge = purging(row);
  return async () => {
    await quickly(async () => {
      for (const folder of FOLDERS) await remove(`${folder}/${mediaId}`);
    });
    await purge();
  };
}

/** Ends what was hidden and not brought back. The line stays, so the seller knows that it was removed. */
export async function endHidden(db: Db): Promise<void> {
  const { rows } = await sql<{ id: string; reason: string }>`
    update media m set hidden_until = null,
      rejected_reason = case when m.rejected_reason = ${HIDDEN} then 'removed' else m.rejected_reason end
    from offer o
    where o.id = m.offer_id and m.hidden_until is not null and not is_held(o.seller_id)
      and (m.hidden_until < now() or m.rejected_reason is distinct from ${HIDDEN})
    returning m.id, m.rejected_reason as reason`.execute(db);
  for (const { id, reason } of rows) {
    // An order that came after the hiding keeps the file.
    if (KEPT_FILES.includes(reason)) await move(`hidden/${id}`, `held/${id}`);
    else await remove(`hidden/${id}`);
  }
}
