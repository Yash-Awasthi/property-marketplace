/** The short video of a local advert: made smaller here, seen by a reviewer before it runs, and never played by itself. */
import { join } from "node:path";
import sharp from "sharp";
import { converter, convertVideo, Unconvertible } from "./convert.ts";
import { type Db, sql } from "./db.ts";
import { publicAddress, remove, save, stores, withOutput, withOwnCopy } from "./files.ts";
import type { Jobs } from "./jobs.ts";
import { malwareIn } from "./malware.ts";
import { cleanMovie } from "./media-formats.ts";
import { notify } from "./notify.ts";
import { screenVideo } from "./screening.ts";
import { settings, switches } from "./settings.ts";

export const videoOf = (row: { videoId: string | null; videoState: string | null }) =>
  row.videoId && row.videoState === "ready"
    ? { url: publicAddress(row.videoId, "small.mp4"), poster: publicAddress(row.videoId, "poster.webp") }
    : null;

/** Why it cannot be used, or null when its files are in place. */
async function make(source: string, id: string): Promise<string | null> {
  if (await malwareIn(source)) return "malware";
  if (!switches.convertMedia || !converter.program()) {
    const problem = await withOutput(`public/${id}/small.mp4`, (path) => cleanMovie(source, path));
    return problem;
  }
  return convertVideo(source, async (folder, movie) => {
    // A second more, because phones round.
    if (movie.seconds > settings.localAdverts.videoSeconds + 1) return "too_long_advert";
    if ((await screenVideo(join(folder, "small.mp4"))) === "bad") return "not_suitable";
    const still = await sharp(join(folder, "poster.png")).resize({ width: 640 }).webp({ quality: 78 }).toBuffer();
    await save(`public/${id}/poster.webp`, still);
    await (stores.remote ?? stores.local).put(`public/${id}/small.mp4`, { path: join(folder, "small.mp4") });
    return null;
  });
}

async function settle(db: Db, videoId: string, reason: string | null): Promise<void> {
  const kept = await db.transaction().execute(async (trx) => {
    const row = await trx
      .updateTable("campaign")
      .set({ videoState: reason ? "refused" : "ready", videoReason: reason })
      .where("videoId", "=", videoId)
      .where("videoState", "=", "checking")
      .returning(["id", "accountId"])
      .executeTakeFirst();
    if (row && reason)
      await notify(trx, row.accountId, "offers", "file_refused", `advert-video:${videoId}`, { reason });
    return row !== undefined;
  });
  // Another video took its place meanwhile.
  if (reason || !kept) await remove(`public/${videoId}`);
}

export async function processAdvertVideo(db: Db, { videoId }: Jobs["advert.process"]): Promise<void> {
  const waits = await db
    .selectFrom("campaign")
    .where("videoId", "=", videoId)
    .where("videoState", "=", "checking")
    .select("id")
    .executeTakeFirst();
  const incoming = `incoming/${videoId}`;
  if (waits) {
    const reason = await withOwnCopy(incoming, (source) => make(source, videoId)).catch((error) => {
      if (error instanceof Unconvertible) return error.message;
      throw error;
    });
    await settle(db, videoId, reason);
  }
  await remove(incoming);
}

/** One whose job failed for good would hold up the advert for ever. */
export async function endAdvertVideos(db: Db): Promise<void> {
  const { rows } = await sql<{ videoId: string }>`
    select video_id from campaign c where video_state = 'checking' and video_at < now() - interval '2 hours'
      and not exists (select 1 from pgboss.job j where j.name = 'advert.process' and j.state in ('created', 'retry', 'active')
        and j.data ->> 'videoId' = c.video_id::text) limit 100`.execute(db);
  for (const { videoId } of rows) await settle(db, videoId, "unreadable");
}
