/** Takes one file back as a whole. */
import { now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import type { Person } from "../../http.ts";
import { setStatus } from "../../publishing.ts";
import { type AfterCommit, removeMedia } from "../../take-down.ts";
import { OPEN, ownOffer } from "../offers.ts";

/**
 * A draft that nobody ever saw is deleted. A listing that is or was public, or waits for its checks,
 * is closed as withdrawn, and its chats stay.
 */
async function takeBack(trx: Trx, person: Person, offerId: string, files: AfterCommit[]) {
  // An offer of the office is out of reach once the right for it is gone.
  const offer = await ownOffer(trx, person, offerId).catch(() => {
    throw new AppError("OFFICE_RIGHT");
  });
  if (!(OPEN as readonly string[]).includes(offer.status)) return;
  const { rows: held } = await sql`select 1 where is_held(${offer.sellerId})`.execute(trx);
  // What a legal hold keeps, or staff paused, is closed and not deleted.
  if (offer.status === "draft" && !offer.publishedAt && !offer.staffHold && !held.length) {
    const pictures = await trx
      .selectFrom("media")
      .where("offerId", "=", offerId)
      .where("addedBy", "is", null)
      .select("id")
      .execute();
    for (const { id } of pictures) files.push(await removeMedia(trx, id));
    const { rows } = await sql<{ gone: boolean }>`select drop_import_draft(${offerId}) as gone`.execute(trx);
    if (rows[0]!.gone) return;
  }
  await setStatus(trx, offerId, "closed", "withdrawn");
}

export async function undoImport(trx: Trx, person: Person, id: string) {
  const job = await trx
    .selectFrom("listingImport")
    .where("id", "=", id)
    .where("accountId", "=", person.id)
    .select(["state", "archiveKey"])
    .forUpdate()
    .executeTakeFirst();
  if (!job) throw new AppError("NOT_FOUND");
  if (job.state === "undone") throw new AppError("WRONG_STEP");
  const rows = await trx
    .selectFrom("listingImportRow")
    .where("importId", "=", id)
    .where("state", "=", "made")
    .where("offerId", "is not", null)
    .select("offerId")
    .orderBy("line")
    .execute();
  const files: AfterCommit[] = [];
  for (const { offerId } of rows) await takeBack(trx, person, offerId!, files);
  await trx
    .updateTable("listingImportRow")
    .set({ state: "undone" })
    .where("importId", "=", id)
    .where("state", "in", ["made", "waiting", "match"])
    .execute();
  await trx
    .updateTable("listingImport")
    .set({ state: "undone", undoneAt: now, stoppedCode: null, archiveKey: null, archiveReady: false })
    .where("id", "=", id)
    .execute();
  return { files, archiveKey: job.archiveKey };
}
