import { open } from "node:fs/promises";
import exifr from "exifr";
import sharp, { type Sharp } from "sharp";
import { encryptFile, sha256 } from "./crypto.ts";
import { type Db, sql } from "./db.ts";
import { env } from "./env.ts";
import { load, pathOf, remove, save } from "./files.ts";
import { malwareIn } from "./malware.ts";
import { cleanGlb, cleanMovie } from "./media-formats.ts";
import { notify } from "./notify.ts";
import { evaluateOffer } from "./publishing.ts";
import { numbersIn } from "./read-text.ts";

/** A reason the seller can act on. Anything else that goes wrong is tried again. */
class Refused extends Error {}

const PIXELS = 120_000_000;
const WIDTHS = { photo: [480, 960, 1600], floor_plan: [480, 960, 2000], photo_360: [2048, 4096] } as const;

/** 64 bits that stay the same when a picture is resized or saved again. */
async function pictureHash(image: Sharp): Promise<bigint> {
  const pixels = await image.clone().greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
  let hash = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) hash = (hash << 1n) | (pixels[y * 9 + x]! > pixels[y * 9 + x + 1]! ? 1n : 0n);
  }
  return BigInt.asIntN(64, hash);
}

async function processImage(id: string, kind: keyof typeof WIDTHS, original: Buffer) {
  const image = sharp(original, { limitInputPixels: PIXELS, failOn: "error" }).rotate();
  const info = await image.metadata().catch(() => null);
  if (!info || !["jpeg", "png", "webp"].includes(info.format)) throw new Refused("not_a_picture");
  const [width, height] = [info.autoOrient.width, info.autoOrient.height];
  if (Math.min(width, height) < 300) throw new Refused("too_small");
  if (kind === "photo_360" && Math.abs(width / height - 2) > 0.1) throw new Refused("not_a_panorama");

  const taken = await exifr
    .parse(original, { gps: true, pick: ["GPSLatitude", "GPSLongitude", "DateTimeOriginal"] })
    .catch(() => null);
  const variants: { width: number; height: number; url: string }[] = [];
  for (const wanted of WIDTHS[kind]) {
    // Saving again drops position, camera and every other hidden detail.
    const { data, info: made } = await image
      .clone()
      .resize({ width: Math.min(wanted, width) })
      .webp({ quality: 78 })
      .toBuffer({ resolveWithObject: true })
      .catch(() => {
        throw new Refused("damaged");
      });
    await save(`public/${id}/${made.width}.webp`, data);
    variants.push({ width: made.width, height: made.height, url: `/v1/files/${id}/${made.width}.webp` });
    if (wanted >= width) break;
  }
  if (kind !== "photo_360" && env.READ_PICTURES === "on") {
    const found = await numbersIn(
      await image.clone().resize({ width: 1600, withoutEnlargement: true }).png().toBuffer(),
    );
    if (found) throw new Refused("contact_in_picture");
  }
  return {
    variants,
    publicKey: null as string | null,
    hash: await pictureHash(image),
    details: taken && {
      latitude: taken.latitude as number | undefined,
      longitude: taken.longitude as number | undefined,
      takenAt: taken.DateTimeOriginal as Date | undefined,
    },
  };
}

export async function processMedia(db: Db, mediaId: string): Promise<void> {
  const item = await db.selectFrom("media").where("id", "=", mediaId).selectAll().executeTakeFirst();
  if (item?.state !== "checking") return;
  const incoming = `incoming/${mediaId}`;
  try {
    if (await malwareIn(pathOf(incoming))) throw new Refused("malware");
    let result: Awaited<ReturnType<typeof processImage>>;
    if (item.kind === "photo" || item.kind === "photo_360" || item.kind === "floor_plan") {
      result = await processImage(mediaId, item.kind, await load(incoming));
    } else {
      const name = item.kind === "model_3d" ? "model.glb" : "video.mp4";
      const clean = item.kind === "model_3d" ? cleanGlb : cleanMovie;
      const target = `public/${mediaId}/${name}`;
      const problem = await clean(pathOf(incoming), pathOf(target));
      if (problem) throw new Refused(problem);
      result = { variants: [], publicKey: `/v1/files/${mediaId}/${name}`, hash: 0n, details: null };
    }
    const file = await open(pathOf(incoming));
    const fingerprint = sha256(
      await file.read(Buffer.alloc(2 ** 20), 0, 2 ** 20, 0).then((part) => part.buffer.subarray(0, part.bytesRead)),
    );
    await file.close();

    await db.transaction().execute(async (trx) => {
      const copyOf = result.hash
        ? await trx
            .selectFrom("media")
            .innerJoin("offer", "offer.id", "media.offerId")
            .where("media.state", "=", "ready")
            .where("offer.propertyId", "!=", (eb) =>
              eb.selectFrom("offer").where("id", "=", item.offerId).select("propertyId"),
            )
            .where(sql<boolean>`bit_count((media.picture_hash # ${String(result.hash)}::bigint)::bit(64)) <= 3`)
            .select("media.id")
            .limit(1)
            .executeTakeFirst()
        : undefined;
      const saved = await trx
        .updateTable("media")
        .set({
          state: "ready",
          variants: JSON.stringify(result.variants),
          publicKey: result.publicKey,
          sha256: fingerprint,
          pictureHash: result.hash ? sql<number>`${String(result.hash)}::bigint` : null,
          privateDetails: JSON.stringify({ ...result.details, ...(copyOf && { copyOf: copyOf.id }) }),
        })
        .where("id", "=", mediaId)
        .where("state", "=", "checking")
        .returning("id")
        .executeTakeFirst();
      if (saved) await evaluateOffer(trx, item.offerId);
    });
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    await remove(`public/${mediaId}`);
    await db.transaction().execute(async (trx) => {
      await trx
        .updateTable("media")
        .set({ state: "rejected", rejectedReason: error.message })
        .where("id", "=", mediaId)
        .execute();
      const offer = await trx
        .selectFrom("offer")
        .where("id", "=", item.offerId)
        .select("sellerId")
        .executeTakeFirstOrThrow();
      await notify(trx, offer.sellerId, "offers", "file_refused", `media:${mediaId}`, {
        offerId: item.offerId,
        reason: error.message,
      });
      await evaluateOffer(trx, item.offerId);
    });
  }
  await remove(incoming);
}

function documentType(data: Buffer): string | null {
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (data.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return "image/png";
  if (data.subarray(0, 4).toString() === "RIFF" && data.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (data.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  return null;
}

export async function processDocument(db: Db, documentId: string): Promise<void> {
  const item = await db.selectFrom("document").where("id", "=", documentId).selectAll().executeTakeFirst();
  if (item?.state !== "checking") return;
  const infected = await malwareIn(pathOf(`incoming/${documentId}`));
  const data = await load(`incoming/${documentId}`);
  let contentType = documentType(data);
  // A PDF that runs programs or carries other files has no place among ownership papers.
  const active =
    contentType === "application/pdf" &&
    /\/(?:JavaScript|JS|Launch|EmbeddedFile|OpenAction)\b/.test(data.toString("latin1"));
  const refused = infected ? "malware" : !contentType ? "wrong_type" : active ? "active_content" : null;
  if (!refused) {
    // A photo sent to a stranger must not carry the place where it was taken.
    const shared = item.kind === "chat" && contentType !== "application/pdf";
    const kept = shared
      ? await sharp(data, { limitInputPixels: 60_000_000 })
          .rotate()
          .resize(2000, 2000, { fit: "inside", withoutEnlargement: true })
          .webp()
          .toBuffer()
      : data;
    await save(item.storageKey, encryptFile(kept));
    if (shared) contentType = "image/webp";
  }
  await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("document")
      .set({
        state: refused ? "rejected" : "ready",
        contentType,
        rejectedReason: refused,
        contentHash: sha256(data),
      })
      .where("id", "=", documentId)
      .execute();
    if (refused) {
      await notify(trx, item.accountId, "offers", "file_refused", `document:${documentId}`, { reason: refused });
    }
  });
  await remove(`incoming/${documentId}`);
}
