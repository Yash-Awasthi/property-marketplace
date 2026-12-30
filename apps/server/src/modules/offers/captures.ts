import { writeFile } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { decryptFile, encryptFile, newToken, sha256 } from "../../crypto.ts";
import { asAccount, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { inTemp, load, remove, save } from "../../files.ts";
import { metresBetween } from "../../geo.ts";
import { change, idParam, limit, signedIn, staff } from "../../http.ts";
import { addressOf } from "../../limits.ts";
import { malwareIn } from "../../malware.ts";
import { captureNeeded, evaluateOffer } from "../../publishing.ts";
import { settings } from "../../settings.ts";
import { ensureRoom } from "../../storage.ts";
import { ownOffer } from "./shared.ts";

const MOST_BYTES = { photo: 12 * 2 ** 20, video: 40 * 2 ** 20 } as const;
const token = z.string().regex(/^[\w-]{20,100}$/);
const shot = z.strictObject({
  token,
  kind: z.enum(["photo", "video"]),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).max(100_000),
});

/** The type of a video from its first bytes. */
function videoType(data: Buffer): string | null {
  if (data.subarray(4, 8).toString() === "ftyp") return "video/mp4";
  return data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) ? "video/webm" : null;
}

/** The open capture of a link. Whoever holds the link is at the property and may have no account. */
const openCapture = (trx: Trx, given: string) =>
  trx
    .selectFrom("capture")
    .innerJoin("offer", "offer.id", "capture.offerId")
    .innerJoin("property", "property.id", "offer.propertyId")
    .where("capture.tokenHash", "=", sha256(given))
    .where("capture.sentAt", "is", null)
    .where("capture.expiresAt", ">", now)
    .where("offer.status", "in", ["draft", "checking", "live", "paused"])
    .select(["capture.id", "capture.code", "capture.expiresAt", "capture.offerId", "property.type"])
    .forUpdate("capture")
    .executeTakeFirst()
    .then((row) => {
      if (!row) throw new AppError("LINK_ENDED");
      return row;
    });

const filesOf = (trx: Trx, captureId: string) =>
  trx
    .selectFrom("captureFile")
    .where("captureId", "=", captureId)
    .orderBy("createdAt")
    .select(["id", "kind"])
    .execute();

export function captures(app: FastifyInstance) {
  const { db } = app;
  if (!app.hasContentTypeParser("application/octet-stream")) {
    app.addContentTypeParser("application/octet-stream", (_request, payload, done) => done(null, payload));
  }

  app.get("/offers/:id/capture", async (request) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => {
      const offer = await ownOffer(trx, person, id);
      return asSystem(async () => {
        const row = await trx
          .selectFrom("offer")
          .innerJoin("property", "property.id", "offer.propertyId")
          .where("offer.id", "=", id)
          .select([
            "offer.id",
            "offer.sellerId",
            "offer.publishedAt",
            "offer.captureAsked",
            "offer.captureAskedAt",
            "offer.captureAnsweredAt",
            "property.type",
          ])
          .executeTakeFirstOrThrow();
        const last = await trx
          .selectFrom("capture")
          .where("offerId", "=", id)
          .orderBy("createdAt", "desc")
          .select(["createdAt", "expiresAt", "sentAt"])
          .limit(1)
          .executeTakeFirst();
        const asked = row.captureAskedAt;
        return {
          needed: await captureNeeded(trx, row),
          asked: row.captureAsked,
          answer: Boolean(
            asked && offer.sellerRole === "owner" && (!row.captureAnsweredAt || row.captureAnsweredAt < asked),
          ),
          last: last ?? null,
          hours: settings.capture.hours,
        };
      });
    });
  });

  /** A new link ends the one before it. */
  app.post("/offers/:id/capture", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await limit(db, `capture:${signedIn(request).id}`, settings.capture.linksPerDay, 86_400);
    const made = await change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      if (["closed", "expired", "removed"].includes(offer.status)) throw new AppError("WRONG_STEP");
      const secret = newToken();
      return asSystem(async () => {
        await trx
          .updateTable("capture")
          .set({ expiresAt: now })
          .where("offerId", "=", id)
          .where("sentAt", "is", null)
          .where("expiresAt", ">", now)
          .execute();
        const { expiresAt } = await trx
          .insertInto("capture")
          .values({
            offerId: id,
            tokenHash: sha256(secret),
            code: String(crypto.getRandomValues(new Uint32Array(1))[0]! % 10_000).padStart(4, "0"),
            madeBy: person.id,
            expiresAt: sql<Date>`now() + make_interval(hours => ${settings.capture.hours})`,
          })
          .returning("expiresAt")
          .executeTakeFirstOrThrow();
        return { token: secret, expiresAt };
      });
    });
    return reply.status(201).send(made);
  });

  /** An owner answers for the property with their account. The words stand on the page and in the audit record. */
  app.post("/offers/:id/capture/answer", async (request) => {
    const { id } = idParam.parse(request.params);
    z.strictObject({ mine: z.literal(true) }).parse(request.body);
    return change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      if (offer.sellerId !== person.id || offer.sellerRole !== "owner") throw new AppError("NOT_ALLOWED");
      const saved = await trx
        .updateTable("offer")
        .set({ captureAnsweredAt: now })
        .where("id", "=", id)
        .where("captureAskedAt", "is not", null)
        .returning("id")
        .executeTakeFirst();
      if (!saved) throw new AppError("WRONG_STEP");
      await audit(trx, person.id, "offer.answer_for_property", { type: "offer", id }, null);
      return { status: await evaluateOffer(trx, id) };
    });
  });

  // For whoever holds the link ------------------------------------------------

  const anyone = { config: { who: "anyone" as const } };

  app.post("/capture/open", anyone, async (request) => {
    await limit(db, `capture-open:${addressOf(request)}`, 60, 3600);
    const { token: given } = z.strictObject({ token }).parse(request.body);
    return asSystem(() =>
      db.transaction().execute(async (trx) => {
        const { id, offerId: _, ...shown } = await openCapture(trx, given);
        const { photos, mostPhotos, seconds } = settings.capture;
        return { ...shown, photos, mostPhotos, seconds, files: await filesOf(trx, id) };
      }),
    );
  });

  /** One photo or the video. What says where it was made stands in a header, so that it is in no log of addresses. */
  app.post("/capture/files", { ...anyone, bodyLimit: MOST_BYTES.video }, async (request, reply) => {
    await limit(db, `capture-file:${addressOf(request)}`, 60, 3600);
    let given: unknown;
    try {
      given = JSON.parse(String(request.headers["x-capture"]));
    } catch {
      throw new AppError("BAD_REQUEST");
    }
    const { token: secret, kind, ...place } = shot.parse(given);
    await ensureRoom(db);
    await asSystem(() => db.transaction().execute((trx) => openCapture(trx, secret)));
    const parts: Buffer[] = [];
    let bytes = 0;
    for await (const part of request.body as AsyncIterable<Buffer>) {
      bytes += part.length;
      if (bytes > MOST_BYTES[kind]) throw new AppError("FILE_REFUSED", { extra: { most: MOST_BYTES[kind] } });
      parts.push(part);
    }
    const sent = Buffer.concat(parts);
    let data = sent;
    let contentType: string | null = "image/webp";
    if (kind === "photo") {
      data = await sharp(sent, { limitInputPixels: 60_000_000 })
        .rotate()
        .resize({ width: 1920, height: 1920, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer()
        .catch(() => {
          throw new AppError("FILE_REFUSED");
        });
    } else {
      contentType = videoType(sent);
      const bad = await inTemp(async (path) => {
        await writeFile(path, sent);
        return malwareIn(path);
      });
      if (!contentType || bad) throw new AppError("FILE_REFUSED");
    }
    const id = crypto.randomUUID();
    const storageKey = `capture/${id}`;
    await save(storageKey, encryptFile(data));
    try {
      const files = await asSystem(() =>
        db.transaction().execute(async (trx) => {
          const open = await openCapture(trx, secret);
          const before = await filesOf(trx, open.id);
          const most = kind === "photo" ? settings.capture.mostPhotos : 3;
          if (before.filter((file) => file.kind === kind).length >= most) {
            throw new AppError("FILE_REFUSED", { extra: { mostFiles: most } });
          }
          await trx
            .insertInto("captureFile")
            .values({ id, captureId: open.id, kind, storageKey, contentType: contentType!, ...place })
            .execute();
          return filesOf(trx, open.id);
        }),
      );
      return reply.status(201).send({ files });
    } catch (error) {
      await remove(storageKey);
      throw error;
    }
  });

  app.post("/capture/send", anyone, async (request) => {
    const { token: given } = z.strictObject({ token }).parse(request.body);
    return asSystem(() =>
      db.transaction().execute(async (trx) => {
        const open = await openCapture(trx, given);
        const files = await filesOf(trx, open.id);
        const enough =
          files.filter((file) => file.kind === "photo").length >= settings.capture.photos &&
          files.some((file) => file.kind === "video");
        if (!enough) throw new AppError("WRONG_STEP");
        await trx.updateTable("capture").set({ sentAt: now }).where("id", "=", open.id).execute();
        await evaluateOffer(trx, open.offerId);
        return { sent: true };
      }),
    );
  });
}

/** For the page of the reviewer: what was made on the spot, and how far from the pin each was made. */
export async function captureOf(trx: Trx, offer: { id: string; latitude: number; longitude: number }) {
  const row = await trx
    .selectFrom("capture")
    .where("offerId", "=", offer.id)
    .where("sentAt", "is not", null)
    .orderBy("sentAt", "desc")
    .select(["id", "code", "sentAt"])
    .limit(1)
    .executeTakeFirst();
  if (!row) return null;
  const files = await trx
    .selectFrom("captureFile")
    .where("captureId", "=", row.id)
    .orderBy("createdAt")
    .select(["id", "kind", "latitude", "longitude", "accuracyM", "createdAt"])
    .execute();
  return {
    code: row.code,
    sentAt: row.sentAt,
    files: files.map((file) => ({
      ...file,
      metres: Math.round(metresBetween([file.longitude, file.latitude], [offer.longitude, offer.latitude])),
    })),
  };
}

export function captureCases(app: FastifyInstance) {
  app.get("/staff/capture-files/:id", async (request, reply) => {
    const person = staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const file = await asAccount(app.db, person.id, (trx) =>
      trx.selectFrom("captureFile").where("id", "=", id).select(["storageKey", "contentType"]).executeTakeFirst(),
    );
    if (!file) throw new AppError("NOT_FOUND");
    return reply
      .header("content-type", file.contentType)
      .header("content-security-policy", "default-src 'none'; sandbox")
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, no-store")
      .send(decryptFile(await load(file.storageKey)));
  });
}
