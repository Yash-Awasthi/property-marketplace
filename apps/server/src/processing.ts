import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import exifr from "exifr";
import type { Selectable } from "kysely";
import sharp, { type Sharp } from "sharp";
import { converter, convertScan, convertVideo, decodeHeic, Unconvertible } from "./convert.ts";
import { decryptFile, encryptFile, sha256 } from "./crypto.ts";
import { type Db, now, sql, type Trx } from "./db.ts";
import type { DB } from "./db-types.ts";
import { env } from "./env.ts";
import { inTemp, load, move, publicAddress, remove, save, stores, withOutput, withOwnCopy } from "./files.ts";
import { hasAadhaarNumber, isAadhaarCard, isMasked } from "./identity-number.ts";
import { malwareIn, SCANNER_DOWN } from "./malware.ts";
import { cleanGlb, cleanMovie, sourceOf } from "./media-formats.ts";
import { notify } from "./notify.ts";
import { isMissing, STORE_DOWN } from "./object-store.ts";
import { readPdf } from "./pdf.ts";
import { evaluateOffer } from "./publishing.ts";
import { coverCodes } from "./qr-code.ts";
import { readAnyWay, readText, showsContact } from "./read-text.ts";
import { screenPictures, screenVideo, type Verdict } from "./screening.ts";
import { switches } from "./settings.ts";
import { recountStorage } from "./storage.ts";
import { settleSoon } from "./take-down.ts";
import { changeWaits } from "./trust.ts";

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

/** Faults of a try that say nothing about the file: the file store or the scanner was away. */
export const AWAY_FAULTS = [STORE_DOWN, SCANNER_DOWN];

/** A file that keeps stopping its job, for example by taking all memory, is given up. */
async function givenUp(db: Db, key: "mediaId" | "documentId", id: string) {
  const { rows } = await sql<{ tries: number }>`
    select coalesce(sum(retry_count + 1), 0)::int as tries from pgboss.job
    where name like '%.process' and state <> 'created' and data ->> ${key} = ${id}
      and coalesce(output ->> 'message', '') <> all(${AWAY_FAULTS}::text[])`.execute(db);
  return rows[0]!.tries > TRIES;
}

/** Refuses a picture that shows an identity number or a way to reach somebody. */
async function refuseNumbers(image: Sharp): Promise<void> {
  const shown = await image.clone().resize({ width: 1600, withoutEnlargement: true }).png().toBuffer();
  const readings = await readText(shown, "photos");
  if (readings.some(({ text }) => hasAadhaarNumber(text))) throw new Refused("identity_number");
  if (showsContact(readings)) throw new Refused("contact_in_picture");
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

/** The picture ready to be read, its size and what was sent. */
async function openPicture(original: Buffer, path: string) {
  if (switches.convertMedia && sourceOf(original.subarray(0, 64)) === "image/heic") {
    // Already turned the right way up.
    const { data, width, height } = await decodeHeic(path);
    const source = sharp(data, { raw: { width, height, channels: 4 }, limitInputPixels: PIXELS }).removeAlpha();
    return { source, width, height, sourceType: "image/heic" };
  }
  const source = sharp(original, { limitInputPixels: PIXELS, failOn: "error" }).rotate();
  const info = await source.metadata().catch(() => null);
  if (!info || !["jpeg", "png", "webp"].includes(info.format)) throw new Refused("not_a_picture");
  const { width, height } = info.autoOrient;
  return { source, width, height, sourceType: `image/${info.format}` };
}

/** A new picture of a public listing waits for a reviewer, and what was approved stays. */
async function heldBack(db: Db, offerId: string): Promise<boolean> {
  const offer = await db
    .selectFrom("offer")
    .where("id", "=", offerId)
    .select(["sellerId", "publishedAt", "status"])
    .executeTakeFirst();
  return offer !== undefined && changeWaits(db, offer);
}
const orHeld = (found: Verdict, held: boolean): Verdict => (found === "clear" && held ? "waiting" : found);

async function processImage(id: string, kind: keyof typeof WIDTHS, original: Buffer, path: string, held: boolean) {
  const { source, width, height, sourceType } = await openPicture(original, path);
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
  const found = await screenPictures([
    await image.clone().resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true }).png().toBuffer(),
  ]);
  const screening = orHeld(found, held);
  if (screening === "bad") throw new Refused("not_suitable");
  // Read before anything is saved, so nobody sees a picture that is then taken back.
  if (env.READ_PICTURES === "on") await refuseNumbers(image);
  // What waits for a person is kept where nobody can ask for it.
  const folder = screening === "clear" ? "public" : "hidden";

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
    await save(`${folder}/${id}/${made.width}.webp`, data);
    variants.push({ width: made.width, height: made.height, url: publicAddress(id, `${made.width}.webp`) });
    if (wanted >= small.info.width) break;
  }
  return {
    screening,
    variants,
    publicKey: null as string | null,
    // Plans are mostly white, and two of them would look like copies.
    hash: kind === "floor_plan" ? 0n : await pictureHash(image),
    edited: await editingMarks(original),
    details: taken && {
      latitude: taken.latitude as number | undefined,
      longitude: taken.longitude as number | undefined,
      takenAt: taken.DateTimeOriginal as Date | undefined,
    },
    sourceType: switches.convertMedia ? sourceType : null,
    seconds: null as number | null,
  };
}

/** Two sizes and a still picture, made by the converter from whatever the phone recorded. */
function processVideo(id: string, path: string, held: boolean): Promise<Processed> {
  return convertVideo(path, async (folder, movie) => {
    const screening = orHeld(await screenVideo(join(folder, "video.mp4")), held);
    if (screening === "bad") throw new Refused("not_suitable");
    const place = screening === "clear" ? "public" : "hidden";
    const store = stores.remote ?? stores.local;
    const still = await sharp(join(folder, "poster.png")).webp({ quality: 78 }).toBuffer();
    await save(`${place}/${id}/poster.webp`, still);
    for (const name of ["small.mp4", "video.mp4"])
      await store.put(`${place}/${id}/${name}`, { path: join(folder, name) });
    return {
      screening,
      variants: [
        { width: movie.width, height: movie.height, url: publicAddress(id, "poster.webp") },
        { ...movie.small, url: publicAddress(id, "small.mp4") },
      ],
      publicKey: publicAddress(id, "video.mp4"),
      hash: 0n,
      edited: false,
      details: null,
      sourceType: `${movie.type}; codecs=${movie.codec}`.slice(0, 60),
      seconds: movie.seconds,
    };
  });
}

/** Over every byte, without holding a video in memory. */
async function fingerprintOf(path: string): Promise<Buffer> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest();
}

type Media = Selectable<DB["media"]>;
type Processed = Awaited<ReturnType<typeof processImage>>;

async function record(db: Db, item: Media, result: Processed, fingerprint: Buffer): Promise<void> {
  const mediaId = item.id;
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
        state: result.screening === "clear" ? "ready" : "checking",
        screening: result.screening,
        screenedAt: now,
        rejectedReason: result.screening === "clear" ? null : "looked_at",
        variants: JSON.stringify(result.variants),
        publicKey: result.publicKey,
        sourceType: result.sourceType,
        seconds: result.seconds,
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
    // Deleted, refused or left while it was made: whoever did that looked for the files before they were there.
    const { rows: leaving } =
      await sql`select 1 from offer o join account a on a.id in (o.seller_id, ${item.addedBy}::uuid)
      where o.id = ${item.offerId} and a.delete_after is not null`.execute(trx);
    if (!saved || leaving.length) await settleSoon(trx, mediaId, []);
  });
}

export async function processMedia(db: Db, mediaId: string): Promise<void> {
  const item = await db.selectFrom("media").where("id", "=", mediaId).selectAll().executeTakeFirst();
  // One that already waits for a person is not looked at again.
  if (item?.state !== "checking" || item.screening) return;
  const incoming = `incoming/${mediaId}`;
  try {
    await withOwnCopy(incoming, async (source) => {
      if (await malwareIn(source)) throw new Refused("malware");
      if (await givenUp(db, "mediaId", mediaId)) throw new Refused("unreadable");
      let result: Processed;
      const held = await heldBack(db, item.offerId);
      const isModel = item.kind === "model_3d" || item.kind === "scan_3d";
      if (item.kind === "photo" || item.kind === "photo_360" || item.kind === "floor_plan") {
        result = await processImage(mediaId, item.kind, await readFile(source), source, held);
      } else if (!isModel && switches.convertMedia && converter.program()) {
        result = await processVideo(mediaId, source, held);
      } else {
        const [name, clean] =
          item.kind === "scan_3d"
            ? (["scan.splat", convertScan] as const)
            : isModel
              ? (["model.glb", cleanGlb] as const)
              : (["video.mp4", cleanMovie] as const);
        const target = `hidden/${mediaId}/${name}`;
        // There is no check for 3D models, so a person looks at each one.
        let screening = "waiting" as Verdict;
        const problem = await withOutput(target, async (path) => {
          const found = await clean(source, path);
          if (!found && !isModel) screening = orHeld(await screenVideo(path), held);
          return found;
        });
        if (problem) throw new Refused(problem);
        if (screening === "bad") throw new Refused("not_suitable");
        if (screening === "clear") {
          await move(target, `public/${mediaId}/${name}`);
          await remove(`hidden/${mediaId}`);
        }
        const publicKey = publicAddress(mediaId, name);
        const unknown = { sourceType: null, seconds: null };
        result = { screening, variants: [], publicKey, hash: 0n, edited: false, details: null, ...unknown };
      }
      await record(db, item, result, await fingerprintOf(source));
    });
  } catch (error) {
    if (!(error instanceof Refused || error instanceof Unconvertible)) throw error;
    await remove(`public/${mediaId}`);
    await remove(`hidden/${mediaId}`);
    await db.transaction().execute(async (trx) => {
      const refused = await trx
        .updateTable("media")
        .set({
          state: "rejected",
          rejectedReason: error.message,
          ...(error.message === "not_suitable" && { screening: "bad", screenedAt: now }),
        })
        .where("id", "=", mediaId)
        .where("state", "=", "checking")
        .returning("id")
        .executeTakeFirst();
      if (refused) await afterRefusal(trx, item, error.message);
    });
  }
  await remove(incoming);
}

export async function afterRefusal(
  trx: Trx,
  item: { id: string; offerId: string; addedBy: string | null },
  reason: string,
) {
  const offer = await trx
    .selectFrom("offer")
    .where("id", "=", item.offerId)
    .select("sellerId")
    .executeTakeFirstOrThrow();
  await recountStorage(trx, item.addedBy ?? offer.sellerId);
  await notify(trx, offer.sellerId, "offers", "file_refused", `media:${item.id}`, { offerId: item.offerId, reason });
  await evaluateOffer(trx, item.offerId);
}

function documentType(data: Buffer): string | null {
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (data.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return "image/png";
  if (data.subarray(0, 4).toString() === "RIFF" && data.subarray(8, 12).toString() === "WEBP") return "image/webp";
  if (data.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  return null;
}

/** The text of a card or paper and pictures of its pages. */
async function lookAt(path: string, type: string, data: Buffer) {
  const reading = env.READ_PICTURES === "on";
  if (type === "application/pdf") {
    const pdf = await readPdf(path, reading);
    if (pdf.problem) throw new Refused(pdf.problem);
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

/** The most pixels one side of a WebP picture can have. */
const WEBP_SIDE = 16_383;

/** Pages below each other in one picture. */
export async function joined(pages: Buffer[]): Promise<Buffer> {
  const sizes = await Promise.all(pages.map((page) => sharp(page).metadata()));
  const share = WEBP_SIDE / sizes.reduce((sum, size) => sum + size.height, 0);
  if (share < 1) {
    const height = (i: number) => Math.max(1, Math.floor(sizes[i]!.height * share));
    return joined(
      await Promise.all(
        pages.map((page, i) =>
          sharp(page)
            .resize({ height: height(i) })
            .toBuffer(),
        ),
      ),
    );
  }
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
  return { covered, lookFirst, count: seen.count, text, pages: seen.pages };
}

/** A visiting card or a code to scan leads away from the site like a typed number. */
async function refuseContacts({ text, pages }: { text: string; pages: Buffer[] }) {
  if (showsContact([{ text, confidence: 100 }])) throw new Refused("contact_in_file");
  for (const page of pages) if (await coverCodes(page)) throw new Refused("code_in_file");
}

/** Looks at an uploaded paper and, when it may be kept, stores it encrypted. */
async function checkPaper(db: Db, item: Selectable<DB["document"]>, path: string) {
  const infected = await malwareIn(path);
  const data = await readFile(path);
  let contentType = documentType(data);
  let refused = infected ? "malware" : !contentType ? "wrong_type" : null;
  let lookFirst = false;
  let pageCount: number | null = null;
  if (!refused) {
    try {
      if (await givenUp(db, "documentId", item.id)) throw new Refused("unreadable");
      const checked = await checkIdentity(item.kind, path, contentType!, data);
      if (item.kind === "chat" && switches.holdMessages) await refuseContacts(checked);
      lookFirst = checked.lookFirst;
      // Counted here once, so that opening a paper need not load it.
      if (contentType === "application/pdf") pageCount = checked.count;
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
  return { data, contentType, refused, lookFirst, pageCount };
}

export async function processDocument(db: Db, documentId: string): Promise<void> {
  const item = await db.selectFrom("document").where("id", "=", documentId).selectAll().executeTakeFirst();
  if (item?.state !== "checking") return;
  const incoming = `incoming/${documentId}`;
  const checked = await withOwnCopy(incoming, (path) => checkPaper(db, item, path));
  const { data, contentType, refused, lookFirst, pageCount } = checked;
  const state = await db.transaction().execute(async (trx) => {
    const changed = await trx
      .updateTable("document")
      .set({
        state: refused ? "rejected" : "ready",
        contentType,
        rejectedReason: refused,
        contentHash: sha256(data),
        lookFirst,
        pageCount,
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

export type StoredCard = "clean" | "deleted" | "covered" | "held" | "missing" | "unreadable";

/** An identity card stored before files were read. Without `act` it only says what would happen. */
export async function checkStoredCard(db: Db, documentId: string, act: boolean): Promise<StoredCard> {
  const item = await db
    .selectFrom("document")
    .where("id", "=", documentId)
    .select([
      "accountId",
      "storageKey",
      sql<boolean>`held_for_case is not null or is_held(account_id)
        or exists (select 1 from complaint_file f where f.document_id = document.id)`.as("held"),
    ])
    .executeTakeFirstOrThrow();
  const stored = await load(item.storageKey).catch((error) => {
    if (isMissing(error)) return null;
    throw error;
  });
  if (!stored) return "missing";
  let covered: Buffer | null;
  try {
    const data = decryptFile(stored);
    const type = documentType(data);
    if (!type) return "unreadable";
    // Opened only in a folder of this server, never in the shared store.
    covered = await inTemp(async (path) => {
      await writeFile(path, data);
      return (await checkIdentity("identity", path, type, data)).covered;
    });
  } catch (error) {
    if (!(error instanceof Refused)) return "unreadable";
    // A masked card from the time when they were taken stays until its own end.
    if (error.message !== "identity_number") return error.message === "masked_not_open" ? "clean" : "unreadable";
    if (item.held) return "held";
    if (act) await refuseStored(db, documentId, item);
    return "deleted";
  }
  if (!covered) return "clean";
  if (act) {
    await save(item.storageKey, encryptFile(covered));
    await db.updateTable("document").set({ contentType: "image/webp" }).where("id", "=", documentId).execute();
  }
  return "covered";
}

async function refuseStored(db: Db, id: string, { accountId, storageKey }: { accountId: string; storageKey: string }) {
  await db.transaction().execute(async (trx) => {
    await trx
      .updateTable("document")
      .set({ state: "rejected", rejectedReason: "identity_number", deleteAfter: null })
      .where("id", "=", id)
      .execute();
    // A check that somebody has passed stays. One that waits has nothing left to look at.
    await trx
      .updateTable("verification")
      .set({ result: "expired", note: "replaced", checkedAt: now })
      .where("documentId", "=", id)
      .where("result", "=", "pending")
      .execute();
    await notify(trx, accountId, "offers", "file_refused", `document:${id}`, { reason: "identity_number" });
  });
  await remove(storageKey);
}
