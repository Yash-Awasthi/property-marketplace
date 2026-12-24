import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import exifr from "exifr";
import sharp, { type Sharp } from "sharp";
import { encryptFile, sha256 } from "./crypto.ts";
import { type Db, sql } from "./db.ts";
import { env } from "./env.ts";
import { load, pathOf, remove, save } from "./files.ts";
import { hasAadhaarNumber, isAadhaarCard, isMasked } from "./identity-number.ts";
import { malwareIn } from "./malware.ts";
import { cleanGlb, cleanMovie } from "./media-formats.ts";
import { notify } from "./notify.ts";
import { readPdf } from "./pdf.ts";
import { evaluateOffer } from "./publishing.ts";
import { coverCodes } from "./qr-code.ts";
import { readAnyWay, readText, showsContact } from "./read-text.ts";
import { switches } from "./settings.ts";

/** A reason the seller can act on. Anything else that goes wrong is tried again. */
class Refused extends Error {}

/** Large enough for the 200 megapixel cameras of phones. */
const PIXELS = 270_000_000;
const TRIES = 5;
const WIDTHS = { photo: [480, 960, 1600], floor_plan: [480, 960, 2000], photo_360: [2048, 4096] } as const;

/** A fault in the file itself. Trying again would fail the same way. */
const fromFile = <T>(work: Promise<T>): Promise<T> =>
  work.catch(() => {
    throw new Refused("damaged");
  });

/** A file that keeps stopping its job, for example by taking all memory, is given up. */
async function givenUp(db: Db, job: "media.process" | "document.process", key: string, id: string) {
  const { rows } = await sql<{ tries: number }>`
    select coalesce(sum(retry_count + 1), 0)::int as tries from pgboss.job
    where name = ${job} and state <> 'created' and data ->> ${key} = ${id}`.execute(db);
  return rows[0]!.tries > TRIES;
}

/** 64 bits that stay the same when a picture is resized or saved again. */
async function pictureHash(image: Sharp): Promise<bigint> {
  const pixels = await image.clone().greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
  let hash = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) hash = (hash << 1n) | (pixels[y * 9 + x]! > pixels[y * 9 + x + 1]! ? 1n : 0n);
  }
  return BigInt.asIntN(64, hash);
}

/** The same four numbers as the column picture_parts, to look up likely copies by index. */
const hashParts = (hash: bigint) => [0n, 1n, 2n, 3n].map((i) => Number(((hash >> (i * 16n)) & 65535n) + i * 65536n));

const EDITORS = /photoshop|gimp|canva|picsart|photoroom|remini|faceapp|meitu|midjourney|dall|firefly|diffusion/i;

/** Marks that an editing program or a picture generator leaves in a file. */
async function editingMarks(original: Buffer): Promise<boolean> {
  if (original.includes("rainedAlgorithmicMedia")) return true;
  const tags = await exifr.parse(original, { xmp: true }).catch(() => null);
  return EDITORS.test(`${tags?.Software} ${tags?.CreatorTool} ${tags?.ProcessingSoftware}`);
}

async function processImage(id: string, kind: keyof typeof WIDTHS, original: Buffer) {
  const source = sharp(original, { limitInputPixels: PIXELS, failOn: "error" }).rotate();
  const info = await source.metadata().catch(() => null);
  if (!info || !["jpeg", "png", "webp"].includes(info.format)) throw new Refused("not_a_picture");
  const [width, height] = [info.autoOrient.width, info.autoOrient.height];
  if (Math.min(width, height) < 300) throw new Refused("too_small");
  if (kind === "photo_360" && Math.abs(width / height - 2) > 0.1) throw new Refused("not_a_panorama");
  // Read once, already smaller, so a very large picture does not fill the memory.
  const small = await fromFile(
    source
      .resize({ width: 4096, height: 4096, fit: "inside", withoutEnlargement: true })
      .raw()
      .toBuffer({ resolveWithObject: true }),
  );
  const image = sharp(small.data, { raw: small.info });

  const taken = await exifr
    .parse(original, { gps: true, pick: ["GPSLatitude", "GPSLongitude", "DateTimeOriginal"] })
    .catch(() => null);
  const variants: { width: number; height: number; url: string }[] = [];
  for (const wanted of WIDTHS[kind]) {
    // Saving again drops position, camera and every other hidden detail.
    const { data, info: made } = await image
      .clone()
      .resize({ width: Math.min(wanted, small.info.width) })
      .webp({ quality: 78 })
      .toBuffer({ resolveWithObject: true });
    await save(`public/${id}/${made.width}.webp`, data);
    variants.push({ width: made.width, height: made.height, url: `/v1/files/${id}/${made.width}.webp` });
    if (wanted >= small.info.width) break;
  }
  if (env.READ_PICTURES === "on") {
    const readings = await readText(
      await image.clone().resize({ width: 1600, withoutEnlargement: true }).png().toBuffer(),
    );
    if (readings.some(({ text }) => hasAadhaarNumber(text))) throw new Refused("identity_number");
    if (kind !== "photo_360" && showsContact(readings)) throw new Refused("contact_in_picture");
  }
  return {
    variants,
    publicKey: null as string | null,
    hash: await pictureHash(image),
    edited: await editingMarks(original),
    details: taken && {
      latitude: taken.latitude as number | undefined,
      longitude: taken.longitude as number | undefined,
      takenAt: taken.DateTimeOriginal as Date | undefined,
    },
  };
}

/** Over every byte, without holding a video in memory. */
async function fingerprintOf(path: string): Promise<Buffer> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest();
}

export async function processMedia(db: Db, mediaId: string): Promise<void> {
  const item = await db.selectFrom("media").where("id", "=", mediaId).selectAll().executeTakeFirst();
  if (item?.state !== "checking") return;
  const incoming = `incoming/${mediaId}`;
  try {
    if (await malwareIn(pathOf(incoming))) throw new Refused("malware");
    if (await givenUp(db, "media.process", "mediaId", mediaId)) throw new Refused("unreadable");
    let result: Awaited<ReturnType<typeof processImage>>;
    if (item.kind === "photo" || item.kind === "photo_360" || item.kind === "floor_plan") {
      result = await processImage(mediaId, item.kind, await load(incoming));
    } else {
      const name = item.kind === "model_3d" ? "model.glb" : "video.mp4";
      const clean = item.kind === "model_3d" ? cleanGlb : cleanMovie;
      const target = `public/${mediaId}/${name}`;
      const problem = await clean(pathOf(incoming), pathOf(target));
      if (problem) throw new Refused(problem);
      result = { variants: [], publicKey: `/v1/files/${mediaId}/${name}`, hash: 0n, edited: false, details: null };
    }
    const fingerprint = await fingerprintOf(pathOf(incoming));

    await db.transaction().execute(async (trx) => {
      const offer = (column: "propertyId" | "sellerId") =>
        trx.selectFrom("offer").where("id", "=", item.offerId).select(column);
      // A copy on another property, or by another seller of the same one.
      const copyOf = result.hash
        ? await trx
            .selectFrom("media")
            .innerJoin("offer", "offer.id", "media.offerId")
            .where("media.state", "=", "ready")
            .where(sql<boolean>`media.picture_parts && ${hashParts(result.hash)}::int[]`)
            .where((eb) =>
              eb.or([eb("offer.propertyId", "!=", offer("propertyId")), eb("offer.sellerId", "!=", offer("sellerId"))]),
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
          ...(result.edited && { altered: true, alteredFound: true }),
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
      const refused = await trx
        .updateTable("media")
        .set({ state: "rejected", rejectedReason: error.message })
        .where("id", "=", mediaId)
        .where("state", "=", "checking")
        .returning("id")
        .executeTakeFirst();
      if (!refused) return;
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

/** The check of before, kept for one release: it searches the raw bytes. */
const ACTIVE_BYTES = /\/(?:JavaScript|JS|Launch|EmbeddedFile|OpenAction)\b/;

/** The text of a card or paper and pictures of its pages. */
async function lookAt(path: string, type: string, data: Buffer) {
  const reading = env.READ_PICTURES === "on";
  if (type === "application/pdf") {
    const pdf = await readPdf(path, reading);
    const problem = switches.strictPdf ? pdf.problem : ACTIVE_BYTES.test(data.toString("latin1")) && "active_content";
    if (problem) throw new Refused(problem);
    return pdf;
  }
  const page = await fromFile(
    sharp(data, { limitInputPixels: PIXELS, failOn: "error" })
      .rotate()
      .resize({ width: 2500, height: 2500, fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer(),
  );
  return { text: "", count: 1, pages: [page], unread: false };
}

/** Pages below each other in one picture. */
async function joined(pages: Buffer[]): Promise<Buffer> {
  const sizes = await Promise.all(pages.map((page) => sharp(page).metadata()));
  let top = 0;
  const placed = pages.map((input, i) => {
    const place = { input, left: 0, top };
    top += sizes[i]!.height;
    return place;
  });
  const width = Math.max(...sizes.map((size) => size.width));
  return sharp({ create: { width, height: top, channels: 3, background: "#fff" } })
    .composite(placed)
    .webp({ quality: 85 })
    .toBuffer();
}

/**
 * Refuses a full Aadhaar number, covers the codes of a card, and says whether a person
 * has to look first because the reader is not sure.
 */
async function checkIdentity(kind: string, path: string, type: string, data: Buffer) {
  const seen = await lookAt(path, type, data);
  const identity = kind === "identity";
  let text = seen.text;
  let confidence = seen.text.trim() ? 100 : 0;
  if (env.READ_PICTURES === "on") {
    for (const page of seen.pages) {
      const read = await readAnyWay(page, hasAadhaarNumber);
      text += `\n${read.text}`;
      confidence = Math.max(confidence, read.confidence);
    }
  }
  if (hasAadhaarNumber(text)) throw new Refused("identity_number");
  const card = seen.count <= 4 && isAadhaarCard(text, identity);
  if (card && !switches.maskedAadhaar) throw new Refused("masked_not_open");

  const unread = env.READ_PICTURES === "on" && identity && confidence < 50 && !isMasked(text);
  let lookFirst = unread || (card && !isMasked(text)) || (identity && seen.unread);
  let covered: Buffer | null = null;
  // An old code can hold the full number.
  if (card || unread) {
    const pages = await Promise.all(seen.pages.map(async (page) => ({ page, clean: await coverCodes(page) })));
    const found = pages.some(({ clean }) => clean);
    if (found && pages.length === seen.count) covered = await joined(pages.map(({ page, clean }) => clean ?? page));
    if (card && !covered) lookFirst = true;
  }
  return { covered, lookFirst };
}

export async function processDocument(db: Db, documentId: string): Promise<void> {
  const item = await db.selectFrom("document").where("id", "=", documentId).selectAll().executeTakeFirst();
  if (item?.state !== "checking") return;
  const incoming = `incoming/${documentId}`;
  const infected = await malwareIn(pathOf(incoming));
  const data = await load(incoming);
  let contentType = documentType(data);
  let refused = infected ? "malware" : !contentType ? "wrong_type" : null;
  let lookFirst = false;
  if (!refused) {
    try {
      if (await givenUp(db, "document.process", "documentId", documentId)) throw new Refused("unreadable");
      const checked = await checkIdentity(item.kind, pathOf(incoming), contentType!, data);
      lookFirst = checked.lookFirst;
      let kept = checked.covered ?? data;
      if (checked.covered) contentType = "image/webp";
      // A photo sent to a stranger must not carry the place where it was taken.
      if (item.kind === "chat" && contentType !== "application/pdf") {
        kept = await fromFile(
          sharp(kept, { limitInputPixels: PIXELS })
            .rotate()
            .resize(2000, 2000, { fit: "inside", withoutEnlargement: true })
            .webp()
            .toBuffer(),
        );
        contentType = "image/webp";
      }
      await save(item.storageKey, encryptFile(kept));
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      refused = error.message;
    }
  }
  const state = await db.transaction().execute(async (trx) => {
    const changed = await trx
      .updateTable("document")
      .set({
        state: refused ? "rejected" : "ready",
        contentType,
        rejectedReason: refused,
        contentHash: sha256(data),
        lookFirst,
      })
      .where("id", "=", documentId)
      .where("state", "=", "checking")
      .returning("state")
      .executeTakeFirst();
    if (changed && refused) {
      await notify(trx, item.accountId, "offers", "file_refused", `document:${documentId}`, { reason: refused });
    }
    return (
      changed?.state ??
      (await trx.selectFrom("document").where("id", "=", documentId).select("state").executeTakeFirst())?.state
    );
  });
  // Withdrawn or deleted while it was checked: nothing of it is kept.
  if (state !== "ready") await remove(item.storageKey);
  await remove(incoming);
}
