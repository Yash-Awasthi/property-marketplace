/**
 * The one place that decides which photo, video or model disappears. Each function
 * changes the database in the caller's transaction and returns the work on the files,
 * which the caller runs after the commit.
 */
import { type Db, sql, type Trx } from "./db.ts";
import { env } from "./env.ts";
import { AppError } from "./errors.ts";
import { move, remove } from "./files.ts";
import { notify } from "./notify.ts";
import { evaluateOffer } from "./publishing.ts";
import { KEPT_FILES, settings } from "./settings.ts";
import { addStored } from "./storage.ts";

export type AfterCommit = () => Promise<void>;

export const HIDDEN = "hidden_by_staff";

/** Removes copies at the edge by their addresses. There is no edge yet: the one that comes replaces this. */
export const edge = { purge: async (_addresses: string[]): Promise<void> => {} };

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
  const copies = (row.variants ?? []) as { url: string }[];
  const paths = [...copies.map(({ url }) => url), ...(row.publicKey ? [row.publicKey] : [])];
  return async () => {
    // The files are already gone here, so a failing edge must not fail the removal.
    if (paths.length) await edge.purge(paths.map((path) => env.SITE_URL + path)).catch(console.error);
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
  const purge = purging(row);
  return async () => {
    await move(`public/${mediaId}`, `hidden/${mediaId}`);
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
  return () => move(`hidden/${mediaId}`, `public/${mediaId}`);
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
  return keptAside(mediaId, row);
}

function keptAside(mediaId: string, row: Found): AfterCommit {
  const purge = purging(row);
  return async () => {
    await move(`public/${mediaId}`, `held/${mediaId}`);
    await move(`hidden/${mediaId}`, `held/${mediaId}`);
    await remove(`incoming/${mediaId}`);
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
  const purge = purging(row);
  return async () => {
    for (const folder of ["public", "hidden", "held", "incoming"]) await remove(`${folder}/${mediaId}`);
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
