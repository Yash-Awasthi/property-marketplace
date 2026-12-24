import { createHmac } from "node:crypto";
import type { Readable } from "node:stream";
import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../audit.ts";
import { decryptFile, same } from "../crypto.ts";
import { asAccount, now, sql } from "../db.ts";
import { env } from "../env.ts";
import { AppError } from "../errors.ts";
import { load, move, publicRoot, remove, writePart } from "../files.ts";
import { change, idParam, limit, signedIn } from "../http.ts";
import { enqueue } from "../jobs.ts";
import { evaluateOffer } from "../publishing.ts";
import { recordSecurity } from "../security.ts";
import { KEPT_FILES, settings } from "../settings.ts";
import { ownOffer } from "./offers.ts";

const KINDS = ["photo", "video", "photo_360", "video_360", "model_3d", "floor_plan", "hosted_tour"] as const;
const DOCUMENT_KINDS = [
  "identity",
  "title",
  "tax_receipt",
  "power_of_attorney",
  "rera_certificate",
  "business_registration",
  "land_record",
  "checklist",
  "chat",
  "other",
] as const;
const LINK_SECONDS = 300;

/** Turns a shared tour link into the address that may be embedded, or refuses it. */
export function tourAddress(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.replace(/^www\./, "");
  const id = (value: string | null | undefined, pattern: RegExp) => (value && pattern.test(value) ? value : null);
  if (host === "my.matterport.com") {
    const model = id(url.searchParams.get("m"), /^\w{8,20}$/);
    return model && `https://my.matterport.com/show/?m=${model}`;
  }
  if (host === "kuula.co") {
    const share = id(/^\/(?:share|post)\/(.+)$/.exec(url.pathname)?.[1], /^(?:collection\/)?\w{3,20}$/);
    return share && `https://kuula.co/share/${share}`;
  }
  const video =
    host === "youtu.be"
      ? url.pathname.slice(1)
      : host === "youtube.com" || host === "youtube-nocookie.com"
        ? (url.searchParams.get("v") ?? /^\/(?:embed|shorts)\/(.+)$/.exec(url.pathname)?.[1])
        : null;
  const checked = id(video, /^[\w-]{11}$/);
  return checked && `https://www.youtube-nocookie.com/embed/${checked}`;
}

const signature = (documentId: string, personId: string, expires: number) =>
  createHmac("sha256", Buffer.from(env.HASH_KEY, "hex")).update(`${documentId}|${personId}|${expires}`).digest();

export async function media(app: FastifyInstance) {
  const { db } = app;
  app.addContentTypeParser("application/octet-stream", (_request, payload, done) => done(null, payload));
  await app.register(fastifyStatic, {
    root: publicRoot,
    prefix: "/files/",
    index: false,
    cacheControl: false,
    setHeaders: (reply) => {
      // Each file has its own name and never changes, so browsers may keep it.
      reply.header("cache-control", "public, max-age=31536000, immutable");
      reply.header("content-security-policy", "default-src 'none'; sandbox");
    },
  });

  app.post("/offers/:id/media", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const body = z
      .object({
        kind: z.enum(KINDS),
        bytes: z.int().min(0).default(0),
        altered: z.boolean().default(false),
        label: z.string().trim().max(60).optional(),
        link: z.string().max(500).optional(),
      })
      .parse(request.body);
    const most = settings.upload[body.kind];
    const hostedUrl = body.kind === "hosted_tour" ? tourAddress(body.link ?? "") : null;
    if (body.kind === "hosted_tour" ? !hostedUrl : body.bytes < 1 || body.bytes > most.bytes) {
      throw new AppError("FILE_REFUSED", { extra: { most: most.bytes } });
    }
    const saved = await change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      if (["closed", "expired", "removed"].includes(offer.status)) throw new AppError("WRONG_STEP");
      const { count, last } = await trx
        .selectFrom("media")
        .where("offerId", "=", id)
        .select([
          sql<number>`count(*) filter (where kind = ${body.kind} and state <> 'rejected')`.as("count"),
          sql<number>`coalesce(max(position), 0)`.as("last"),
        ])
        .executeTakeFirstOrThrow();
      if (count >= most.count) throw new AppError("FILE_REFUSED", { extra: { mostFiles: most.count } });
      const row = await trx
        .insertInto("media")
        .values({
          offerId: id,
          kind: body.kind,
          bytes: body.bytes,
          altered: body.altered,
          label: body.label ?? null,
          position: last + 1,
          hostedUrl,
          state: hostedUrl ? "ready" : "uploading",
        })
        .returning(["id", "state"])
        .executeTakeFirstOrThrow();
      return { ...row, offset: 0 };
    });
    return reply.status(201).send(saved);
  });

  app.post("/documents", async (request, reply) => {
    const body = z
      .object({ kind: z.enum(DOCUMENT_KINDS), bytes: z.int().min(1).max(settings.upload.document.bytes) })
      .parse(request.body);
    const person = signedIn(request);
    await limit(db, `document:${person.id}`, settings.upload.document.count, 86_400);
    const saved = await change(request, async (trx) => {
      const id = crypto.randomUUID();
      await trx
        .insertInto("document")
        .values({ id, accountId: person.id, kind: body.kind, bytes: body.bytes, storageKey: `private/${id}` })
        .execute();
      return { id, offset: 0 };
    });
    return reply.status(201).send(saved);
  });

  const uploadParams = z.object({ table: z.enum(["media", "document"]), id: z.uuid() });

  /** The upload must belong to this person. Media belongs to the seller of its offer. */
  const findUpload = (personId: string, table: "media" | "document", id: string) =>
    asAccount(db, personId, async (trx) => {
      const row =
        table === "document"
          ? await trx
              .selectFrom("document")
              .where("id", "=", id)
              .where("accountId", "=", personId)
              .select(["state", "bytes", "uploadedBytes"])
              .executeTakeFirst()
          : await trx
              .selectFrom("media")
              .innerJoin("offer", "offer.id", "media.offerId")
              .where("media.id", "=", id)
              .where((eb) => eb(eb.fn.coalesce("media.addedBy", "offer.sellerId"), "=", personId))
              .select(["media.state", "media.bytes", "media.uploadedBytes"])
              .executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      return row;
    });

  app.get("/uploads/:table/:id", async (request) => {
    const { table, id } = uploadParams.parse(request.params);
    const upload = await findUpload(signedIn(request).id, table, id);
    return { offset: upload.uploadedBytes, bytes: upload.bytes, state: upload.state };
  });

  app.patch("/uploads/:table/:id", async (request) => {
    const { table, id } = uploadParams.parse(request.params);
    const person = signedIn(request);
    const offset = z.coerce.number().int().min(0).parse(request.headers["upload-offset"]);
    const upload = await findUpload(person.id, table, id);
    if (upload.state !== "uploading") throw new AppError("WRONG_STEP");
    if (upload.uploadedBytes !== offset) {
      throw new AppError("UPLOAD_OFFSET", { extra: { offset: upload.uploadedBytes } });
    }
    let end: number;
    try {
      end = await writePart(`incoming/${id}`, offset, request.body as Readable, upload.bytes ?? 0);
    } catch {
      throw new AppError("FILE_REFUSED");
    }
    const kept = await asAccount(db, person.id, (trx) =>
      trx
        .updateTable(table)
        .set({ uploadedBytes: end })
        .where("id", "=", id)
        .where("uploadedBytes", "=", offset)
        .where("state", "=", "uploading")
        .returning("id")
        .executeTakeFirst(),
    );
    if (!kept) throw new AppError("UPLOAD_OFFSET");
    return { offset: end };
  });

  app.post("/uploads/:table/:id/complete", async (request, reply) => {
    const { table, id } = uploadParams.parse(request.params);
    await findUpload(signedIn(request).id, table, id);
    await change(request, async (trx) => {
      const row = await trx
        .updateTable(table)
        .set({ state: "checking" })
        .where("id", "=", id)
        .where("state", "=", "uploading")
        .whereRef("uploadedBytes", "=", "bytes")
        .returning("id")
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      if (table === "media") await enqueue(trx, "media.process", { mediaId: id });
      else await enqueue(trx, "document.process", { documentId: id });
    });
    return reply.status(202).send({ state: "checking" });
  });

  app.patch("/media/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const body = z
      .strictObject({
        position: z.int().min(0).max(10_000),
        label: z.string().trim().max(60),
        altered: z.boolean(),
        /** Points in a panorama that lead to another panorama of the same offer. */
        hotspots: z
          .array(z.object({ to: z.uuid(), yaw: z.number().min(-180).max(180), pitch: z.number().min(-90).max(90) }))
          .max(20),
      })
      .partial()
      .parse(request.body);
    return change(request, async (trx, person) => {
      const item = await trx
        .selectFrom("media")
        .where("id", "=", id)
        .where("addedBy", "is", null)
        .select("offerId")
        .executeTakeFirst();
      if (!item) throw new AppError("NOT_FOUND");
      await ownOffer(trx, person, item.offerId);
      if (body.hotspots?.length) {
        const targets = new Set(body.hotspots.map((spot) => spot.to));
        const found = await trx
          .selectFrom("media")
          .where("id", "in", [...targets])
          .where("offerId", "=", item.offerId)
          .where("kind", "=", "photo_360")
          .select("id")
          .execute();
        if (found.length !== targets.size) throw new AppError("BAD_REQUEST", { fields: { hotspots: "Unknown room" } });
      }
      const { hotspots, ...rest } = body;
      const saved = await trx
        .updateTable("media")
        .set({ ...rest, ...(hotspots && { hotspots: JSON.stringify(hotspots) }) })
        .where("id", "=", id)
        .returning(["id", "position", "label", "altered", "hotspots"])
        .executeTakeFirstOrThrow();
      if (body.altered !== undefined) await evaluateOffer(trx, item.offerId);
      return saved;
    });
  });

  app.delete("/media/:id", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { held } = await change(request, async (trx, person) => {
      const item = await trx
        .selectFrom("media")
        .where("id", "=", id)
        .where("addedBy", "is", null)
        .where((eb) => eb.or([eb("rejectedReason", "is", null), eb("rejectedReason", "not in", KEPT_FILES)]))
        .select(["offerId", sql<boolean>`is_held(${person.id}::uuid)`.as("held")])
        .executeTakeFirst();
      if (!item) throw new AppError("NOT_FOUND");
      await ownOffer(trx, person, item.offerId);
      // Under an order the photo leaves the site but stays as evidence. The seller sees no difference.
      if (item.held) {
        await trx
          .updateTable("media")
          .set({ state: "rejected", rejectedReason: "kept_aside" })
          .where("id", "=", id)
          .execute();
      } else await trx.deleteFrom("media").where("id", "=", id).execute();
      await evaluateOffer(trx, item.offerId);
      return { held: item.held };
    });
    if (held) await move(`public/${id}`, `held/${id}`);
    else await remove(`public/${id}`);
    await remove(`incoming/${id}`);
    return reply.status(204).send();
  });

  app.get("/me/documents", async (request) => {
    const person = signedIn(request);
    const items = await asAccount(db, person.id, (trx) =>
      trx
        .selectFrom("document")
        .where("accountId", "=", person.id)
        .select(["id", "kind", "state", "rejectedReason", "createdAt", "deleteAfter"])
        .orderBy("createdAt", "desc")
        .limit(100)
        .execute(),
    );
    return { items };
  });

  app.get("/documents/:id/link", async (request) => {
    const { id } = idParam.parse(request.params);
    return asAccount(db, signedIn(request).id, async (trx) => {
      const person = signedIn(request);
      // Row rules decide who can see this row: its owner, or a reviewer with open access to it.
      const document = await trx
        .selectFrom("document")
        .where("id", "=", id)
        .where("state", "=", "ready")
        .select(["id", "accountId"])
        .executeTakeFirst();
      if (!document) throw new AppError("NOT_FOUND");
      await audit(trx, person.id, "document.open", { type: "document", id }, null, {
        own: document.accountId === person.id,
      });
      if (document.accountId !== person.id)
        await recordSecurity(trx, request, "paper_opened", person.id, { document: id });
      const expires = Math.floor(Date.now() / 1000) + LINK_SECONDS;
      const sign = signature(id, person.id, expires).toString("base64url");
      return { url: `/v1/documents/${id}/file?expires=${expires}&sign=${sign}`, seconds: LINK_SECONDS };
    });
  });

  app.get("/documents/:id/file", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { expires, sign } = z
      .object({ expires: z.coerce.number().int(), sign: z.string().max(60) })
      .parse(request.query);
    const person = signedIn(request);
    if (expires < Date.now() / 1000 || !same(Buffer.from(sign, "base64url"), signature(id, person.id, expires))) {
      throw new AppError("NOT_FOUND");
    }
    const document = await asAccount(db, person.id, (trx) =>
      trx.selectFrom("document").where("id", "=", id).select(["storageKey", "contentType"]).executeTakeFirst(),
    );
    if (!document) throw new AppError("NOT_FOUND");
    return reply
      .header("content-type", document.contentType ?? "application/octet-stream")
      .header("content-disposition", "inline")
      .header("content-security-policy", "default-src 'none'; sandbox")
      .send(decryptFile(await load(document.storageKey)));
  });

  app.get("/me/verifications", async (request) => {
    const person = signedIn(request);
    const items = await db
      .selectFrom("verification")
      .where("accountId", "=", person.id)
      .select(["id", "kind", "provider", "result", "note", "checkedAt", "expiresAt", "createdAt"])
      .orderBy("createdAt", "desc")
      .limit(50)
      .execute();
    return { items };
  });

  app.post("/me/verifications", async (request, reply) => {
    const body = z
      .object({
        kind: z.enum(["identity", "rera_agent", "rera_project", "business"]),
        documentId: z.uuid(),
        reference: z.string().trim().max(60).optional(),
      })
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const document = await trx
        .selectFrom("document")
        .where("id", "=", body.documentId)
        .where("accountId", "=", person.id)
        .where("state", "in", ["checking", "ready"])
        .select("id")
        .executeTakeFirst();
      if (!document) throw new AppError("NOT_FOUND");
      const waiting = await trx
        .selectFrom("verification")
        .where("accountId", "=", person.id)
        .where("kind", "=", body.kind)
        .where("result", "=", "pending")
        .select("id")
        .executeTakeFirst();
      if (waiting) {
        await trx
          .updateTable("verification")
          .set({ documentId: document.id, reference: body.reference ?? null, createdAt: now })
          .where("id", "=", waiting.id)
          .execute();
        return { id: waiting.id, kind: body.kind, result: "pending" };
      }
      return trx
        .insertInto("verification")
        .values({
          accountId: person.id,
          kind: body.kind,
          provider: "document_review",
          documentId: document.id,
          reference: body.reference ?? null,
        })
        .returning(["id", "kind", "result"])
        .executeTakeFirstOrThrow();
    });
    return reply.status(201).send(saved);
  });
}
