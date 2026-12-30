import { createHmac } from "node:crypto";
import type { Readable } from "node:stream";
import fastifyStatic from "@fastify/static";
import type { FastifyInstance, FastifyReply, FastifyRequest, RouteShorthandOptions } from "fastify";
import type { InsertObject } from "kysely";
import { z } from "zod";
import { audit } from "../audit.ts";
import { decryptFile, same } from "../crypto.ts";
import { asAccount, type Db, now, sql, type Trx } from "../db.ts";
import type { DB } from "../db-types.ts";
import { env } from "../env.ts";
import { AppError } from "../errors.ts";
import { load, moved, openSealed, publicRoot, size, stores, stream, TooLarge, writePart } from "../files.ts";
import { change, idParam, languageOf, limit, type Person, signedIn, staff } from "../http.ts";
import { enqueue, mediaJob } from "../jobs.ts";
import { notify } from "../notify.ts";
import { StoreDown } from "../object-store.ts";
import { leads, sellsAs } from "../office.ts";
import { MOST_PAGES, pagePicture } from "../paper-pages.ts";
import { offerChanged } from "../public-change.ts";
import { evaluateOffer } from "../publishing.ts";
import { showFiles } from "../screening.ts";
import { recordSecurity } from "../security.ts";
import { KEPT_FILES, settings, switches } from "../settings.ts";
import { addStored, ensureRoom, reserve } from "../storage.ts";
import { type AfterCommit, addressesOf, quickly, removeMedia, settleSoon } from "../take-down.ts";
import { cardCase, identityCheck } from "./identity-check.ts";
import { ownOffer } from "./offers.ts";

const KINDS = ["photo", "video", "photo_360", "video_360", "model_3d", "scan_3d", "floor_plan", "hosted_tour"] as const;
const DOCUMENT_KINDS = [
  "identity",
  "title",
  "tax_receipt",
  "power_of_attorney",
  "signed_consent",
  "lease",
  "rera_certificate",
  "business_registration",
  "land_record",
  "checklist",
  "chat",
  "other",
] as const;
const LINK_SECONDS = 300;
/** These registrations have a number that the reviewer looks up. */
const NUMBERED = new Set(["rera_agent", "rera_project"]);
const MASK_NOTICE = {
  masked: [
    "An Aadhaar card must be masked: only the last 4 digits of its number may show.",
    "आधार कार्ड मास्क किया हुआ होना चाहिए: उसके नंबर के केवल आख़िरी 4 अंक दिखें।",
  ],
  none: [
    "We do not accept Aadhaar cards yet. Send a voter card, PAN card, driving licence or passport.",
    "हम अभी आधार कार्ड नहीं लेते। वोटर कार्ड, पैन कार्ड, ड्राइविंग लाइसेंस या पासपोर्ट भेजें।",
  ],
} as const;

const look = z.discriminatedUnion("result", [
  z.object({ result: z.literal("passed") }),
  z.object({ result: z.literal("failed"), reason: z.string().trim().min(5).max(1000) }),
]);
const WAITS = ["waiting", "doubtful"];
const TYPES: Record<string, string> = {
  webp: "image/webp",
  mp4: "video/mp4",
  glb: "model/gltf-binary",
  splat: "application/octet-stream",
};

/** The names of the files of a picture or video. */
const filesOf = (item: { variants: unknown; publicKey: string | null }) =>
  [...(item.variants as { url: string }[]).map(({ url }) => url), ...(item.publicKey ? [item.publicKey] : [])].map(
    (address) => address.slice(address.lastIndexOf("/") + 1),
  );

/** The page waits and tries again. */
export const later = (error: unknown): never => {
  if (error instanceof StoreDown) throw new AppError("TRY_LATER", { extra: { retryAfter: 60 } });
  throw error;
};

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

/** A number must look like one of some state. Whose it is, a reviewer finds out. */
async function knownFormat(db: Db, kind: string, number: string) {
  const key = kind === "rera_agent" ? "agent" : "project";
  const { rows } = await sql<{ format: string | null }>`
    select distinct on (state_code) rules -> 'registrationFormat' ->> ${key} as format
    from state_rule_set where open_to_public order by state_code, version desc`.execute(db);
  if (!rows.length || rows.some(({ format }) => !format || new RegExp(format).test(number))) return;
  throw new AppError("BAD_REQUEST", {
    fields: { reference: "This does not look like a registration number" },
    problems: { reference: { code: "registration_format" } },
  });
}

/** A new file of a listing: within the number the listing may have and the room of whoever sends it. */
export async function addFile(
  trx: Trx,
  offer: { id: string; sellerId: string },
  kind: (typeof KINDS)[number],
  file: Omit<InsertObject<DB, "media">, "offerId" | "position" | "kind">,
) {
  const { count: mostFiles } = settings.upload[kind];
  const { count, last } = await trx
    .selectFrom("media")
    .where("offerId", "=", offer.id)
    .select([
      sql<number>`count(*) filter (where kind = ${kind} and state <> 'rejected')`.as("count"),
      sql<number>`coalesce(max(position), 0)`.as("last"),
    ])
    .executeTakeFirstOrThrow();
  if (count >= mostFiles) throw new AppError("FILE_REFUSED", { extra: { mostFiles } });
  const sender = (file.addedBy as string | null | undefined) ?? offer.sellerId;
  if (!file.hostedUrl) await reserve(trx, sender, Number(file.bytes));
  return trx
    .insertInto("media")
    .values({ ...file, kind, offerId: offer.id, position: last + 1 })
    .returning(["id", "state"])
    .executeTakeFirstOrThrow();
}

/**
 * Sending the bytes of a file, on the site and for the programs of an office. `options` says who may, and puts
 * that person on the request.
 */
export function uploadRoutes(app: FastifyInstance, base: string, options: RouteShorthandOptions = {}) {
  const { db } = app;
  if (!app.hasContentTypeParser("application/octet-stream")) {
    app.addContentTypeParser("application/octet-stream", (_request, payload, done) => done(null, payload));
  }

  const uploadParams = z.object({ table: z.enum(["media", "document"]), id: z.uuid() });

  /** The upload must belong to this person. Media belongs to the seller of its offer and their office. */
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
              .where((eb) =>
                eb.or([
                  eb("media.addedBy", "=", personId),
                  eb.and([eb("media.addedBy", "is", null), sellsAs("offer", personId, "list")]),
                ]),
              )
              .select(["media.state", "media.bytes", "media.uploadedBytes"])
              .executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      return row;
    });

  const keepOffset = (personId: string, table: "media" | "document", id: string, from: number, to: number) =>
    asAccount(db, personId, (trx) =>
      trx
        .updateTable(table)
        .set({ uploadedBytes: to })
        .where("id", "=", id)
        .where("uploadedBytes", "=", from)
        .where("state", "=", "uploading")
        .returning("id")
        .executeTakeFirst(),
    );

  /** Where the browser sends the next part, when it sends it to the store itself. */
  async function nextPart(id: string, offset: number, total: number) {
    if (!stores.remote || offset >= total) return {};
    return { direct: await stores.remote.partAddress(`incoming/${id}`, offset, total).catch(later) };
  }

  app.get(`${base}/:table/:id`, options, async (request) => {
    const { table, id } = uploadParams.parse(request.params);
    const person = signedIn(request);
    const upload = await findUpload(person.id, table, id);
    const { bytes, state } = upload;
    let offset = upload.uploadedBytes ?? 0;
    if (!stores.remote || state !== "uploading") return { offset, bytes, state };
    // The store knows what arrived, also when the page stopped before it could say so.
    const sent = await stores.remote.sent(`incoming/${id}`, bytes ?? 0).catch(later);
    if (sent !== offset) await keepOffset(person.id, table, id, offset, sent);
    offset = sent;
    return { offset, bytes, state, ...(await nextPart(id, offset, bytes ?? 0)) };
  });

  app.patch(`${base}/:table/:id`, options, async (request) => {
    const { table, id } = uploadParams.parse(request.params);
    const person = signedIn(request);
    const offset = z.coerce.number().int().min(0).parse(request.headers["upload-offset"]);
    const upload = await findUpload(person.id, table, id);
    if (upload.state !== "uploading") throw new AppError("WRONG_STEP");
    if (upload.uploadedBytes !== offset) {
      throw new AppError("UPLOAD_OFFSET", { extra: { offset: upload.uploadedBytes } });
    }
    if (stores.remote) {
      // The part is in the store already. This call only says so.
      const total = upload.bytes ?? 0;
      const sent = await stores.remote.sent(`incoming/${id}`, total).catch(later);
      if (sent <= offset) throw new AppError("TRY_LATER", { extra: { retryAfter: 5 } });
      if (!(await keepOffset(person.id, table, id, offset, sent))) throw new AppError("UPLOAD_OFFSET");
      return { offset: sent, ...(await nextPart(id, sent, total)) };
    }
    let end: number;
    try {
      end = await writePart(`incoming/${id}`, offset, request.body as Readable, upload.bytes ?? 0);
    } catch (error) {
      if (error instanceof TooLarge) throw new AppError("FILE_REFUSED");
      request.log.error({ err: error }, "upload not written");
      // The browser waits before it sends the same part again.
      throw new AppError("TRY_LATER", { extra: { retryAfter: 60 } });
    }
    if (!(await keepOffset(person.id, table, id, offset, end))) throw new AppError("UPLOAD_OFFSET");
    return { offset: end };
  });

  app.post(`${base}/:table/:id/complete`, options, async (request, reply) => {
    const { table, id } = uploadParams.parse(request.params);
    const person = signedIn(request);
    const upload = await findUpload(person.id, table, id);
    if (stores.remote && upload.state === "uploading" && upload.uploadedBytes === upload.bytes) {
      if (!(await stores.remote.finish(`incoming/${id}`, upload.bytes ?? 0).catch(later))) {
        await keepOffset(person.id, table, id, upload.uploadedBytes ?? 0, 0);
        throw new AppError("UPLOAD_OFFSET", { extra: { offset: 0 } });
      }
    }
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
      if (table === "media") {
        const { kind } = await trx.selectFrom("media").where("id", "=", id).select("kind").executeTakeFirstOrThrow();
        await enqueue(trx, mediaJob(kind), { mediaId: id });
      } else await enqueue(trx, "document.process", { documentId: id });
    });
    return reply.status(202).send({ state: "checking" });
  });
}

export const newFile = z.object({
  kind: z.enum(KINDS),
  bytes: z.int().min(0).default(0),
  altered: z.boolean().default(false),
  label: z.string().trim().max(60).optional(),
  link: z.string().max(500).optional(),
});

/** The new file of an offer, which the bytes are then sent to. Ask `ensureRoom` first. */
export async function startFile(trx: Trx, person: Person, offerId: string, body: z.infer<typeof newFile>) {
  if (body.kind === "scan_3d" && !switches.scans) throw new AppError("SWITCHED_OFF");
  const most = settings.upload[body.kind].bytes;
  const hostedUrl = body.kind === "hosted_tour" ? tourAddress(body.link ?? "") : null;
  if (body.kind === "hosted_tour" ? !hostedUrl : body.bytes < 1 || body.bytes > most) {
    throw new AppError("FILE_REFUSED", { extra: { most } });
  }
  const offer = await ownOffer(trx, person, offerId);
  if (["closed", "expired", "removed"].includes(offer.status)) throw new AppError("WRONG_STEP");
  // A tour address that staff have not seen yet waits for them.
  const seen =
    hostedUrl && !switches.peopleLookFirst
      ? await trx
          .selectFrom("media")
          .where("hostedUrl", "=", hostedUrl)
          .where("state", "=", "ready")
          .where("screening", "=", "clear")
          .where("screenedBy", "is not", null)
          .select("id")
          .limit(1)
          .executeTakeFirst()
      : undefined;
  const row = await addFile(trx, offer, body.kind, {
    bytes: hostedUrl ? 0 : body.bytes,
    altered: body.altered,
    label: body.label ?? null,
    hostedUrl,
    state: !hostedUrl ? "uploading" : seen ? "ready" : "checking",
    ...(hostedUrl && {
      screening: seen ? "clear" : "waiting",
      screenedAt: now,
      rejectedReason: seen ? null : "looked_at",
    }),
  });
  // No worker looks at a tour that is ready at once, and its label is public too.
  if (seen) await evaluateOffer(trx, offerId);
  return { ...row, offset: 0 };
}

export async function media(app: FastifyInstance) {
  const { db } = app;
  await app.register(fastifyStatic, {
    root: publicRoot,
    prefix: "/files/",
    index: false,
    cacheControl: false,
    // With the shared store the edge serves these. Old addresses work only until the files are moved.
    allowedPath: () => !stores.remote || !moved(),
    setHeaders: (reply) => {
      // A day in the browser, so a removed file is soon gone there. The edge asks again after a week, if no purge came.
      reply.header("cache-control", "public, max-age=86400, s-maxage=604800");
      reply.header("content-security-policy", "default-src 'none'; sandbox");
    },
  });

  app.post("/offers/:id/media", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const body = newFile.parse(request.body);
    signedIn(request);
    if (body.kind !== "hosted_tour") await ensureRoom(db);
    const saved = await change(request, (trx, person) => startFile(trx, person, id, body));
    return reply.status(201).send(saved);
  });

  /** Files that wait for a person, the oldest first. */
  app.get("/staff/pictures", async (request) => {
    staff(request, "reviewer");
    const rows = await db
      .selectFrom("media")
      .where("state", "=", "checking")
      .where("screening", "in", WAITS)
      .select(["id", "offerId", "kind", "screening", "hostedUrl", "label", "variants", "publicKey", "createdAt"])
      .orderBy("createdAt")
      .orderBy("id")
      .limit(50)
      .execute();
    const items = rows.map(({ variants, publicKey, ...item }) => ({
      ...item,
      files: filesOf({ variants, publicKey }).map((name) => `/v1/staff/media/${item.id}/file?name=${name}`),
    }));
    return { items };
  });

  app.get("/staff/media/:id/file", async (request, reply) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const { name } = z.object({ name: z.string().max(40) }).parse(request.query);
    const item = await db
      .selectFrom("media")
      .where("id", "=", id)
      .where("state", "=", "checking")
      .where("screening", "in", WAITS)
      .select(["variants", "publicKey"])
      .executeTakeFirst();
    if (!item || !filesOf(item).includes(name)) throw new AppError("NOT_FOUND");
    const key = `hidden/${id}/${name}`;
    const length = await size(key).catch((error) => {
      if (error instanceof StoreDown) return later(error);
      throw new AppError("NOT_FOUND");
    });
    return reply
      .header("content-type", TYPES[name.slice(name.lastIndexOf(".") + 1)])
      .header("content-length", length)
      .header("content-security-policy", "default-src 'none'; sandbox")
      .header("cache-control", "no-store")
      .send(await stream(key));
  });

  app.post("/staff/media/:id/look", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = look.parse(request.body);
    let files: AfterCommit | undefined;
    const saved = await change(request, async (trx, person) => {
      const item = await trx
        .selectFrom("media")
        .innerJoin("offer", "offer.id", "media.offerId")
        .where("media.id", "=", id)
        .select([
          "media.offerId",
          "media.state",
          "media.screening",
          "media.variants",
          "media.publicKey",
          "offer.sellerId",
          "offer.propertyId",
          sql<string>`coalesce(media.added_by, offer.seller_id)`.as("owner"),
          sql<number>`coalesce(media.bytes, 0)::float8`.as("bytes"),
        ])
        .forUpdate("media")
        .executeTakeFirst();
      if (!item) throw new AppError("NOT_FOUND");
      if (item.state !== "checking" || !WAITS.includes(item.screening ?? "")) throw new AppError("WRONG_STEP");
      // Staff may not decide about their own files or a property they sell.
      const own = await trx
        .selectFrom("offer")
        .where("propertyId", "=", item.propertyId)
        .where("sellerId", "=", person.id)
        .select("id")
        .limit(1)
        .executeTakeFirst();
      if (own || item.owner === person.id) throw new AppError("NOT_ALLOWED");
      const passed = body.result === "passed";
      const state = passed ? "ready" : "rejected";
      await trx
        .updateTable("media")
        .set({
          state,
          screening: passed ? "clear" : "bad",
          screenedBy: person.id,
          screenedAt: now,
          rejectedReason: passed ? null : "not_suitable",
          // The daily clean-up deletes what was refused, unless a legal hold lasts.
          ...(!passed && { hiddenUntil: now }),
        })
        .where("id", "=", id)
        .execute();
      if (passed) {
        await settleSoon(trx, id, addressesOf(item));
        files = () => quickly(() => showFiles(id, filesOf(item)));
      } else {
        await addStored(trx, item.owner, -item.bytes);
        await notify(trx, item.sellerId, "offers", "file_refused", `media:${id}`, {
          offerId: item.offerId,
          reason: "not_suitable",
        });
      }
      await audit(trx, person.id, "media.look", { type: "media", id }, body.result === "failed" ? body.reason : null, {
        result: body.result,
      });
      await evaluateOffer(trx, item.offerId);
      return { state };
    });
    await files?.();
    return saved;
  });

  app.post("/documents", async (request, reply) => {
    const body = z
      .object({ kind: z.enum(DOCUMENT_KINDS), bytes: z.int().min(1).max(settings.upload.document.bytes) })
      .parse(request.body);
    const person = signedIn(request);
    await ensureRoom(db);
    await limit(db, `document:${person.id}`, settings.upload.document.count, 86_400);
    const saved = await change(request, async (trx) => {
      await reserve(trx, person.id, body.bytes);
      const id = crypto.randomUUID();
      await trx
        .insertInto("document")
        .values({ id, accountId: person.id, kind: body.kind, bytes: body.bytes, storageKey: `private/${id}` })
        .execute();
      return { id, offset: 0 };
    });
    if (body.kind !== "identity") return reply.status(201).send(saved);
    const [en, hi] = MASK_NOTICE[switches.maskedAadhaar ? "masked" : "none"];
    return reply.status(201).send({ ...saved, notice: languageOf(request) === "hi" ? hi : en });
  });

  uploadRoutes(app, "/uploads");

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
      .refine((value) => Object.keys(value).length > 0, "Nothing to change")
      .parse(request.body);
    return change(request, async (trx, person) => {
      const item = await trx
        .selectFrom("media")
        .where("id", "=", id)
        .where("addedBy", "is", null)
        .select(["offerId", "alteredFound"])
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
        .set({
          ...rest,
          // A mark that we set stays, whatever the seller sends.
          ...(item.alteredFound && { altered: true }),
          ...(hotspots && { hotspots: JSON.stringify(hotspots) }),
        })
        .where("id", "=", id)
        .returning(["id", "position", "label", "altered", "hotspots"])
        .executeTakeFirstOrThrow();
      if (body.altered !== undefined || body.label !== undefined) await evaluateOffer(trx, item.offerId);
      await offerChanged(trx, item.offerId);
      return saved;
    });
  });

  app.put("/offers/:id/media/order", { config: { who: "active" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    const { ids } = z.object({ ids: z.array(z.uuid()).min(1).max(200) }).parse(request.body);
    return change(request, async (trx, person) => {
      await ownOffer(trx, person, id);
      const rows = await trx
        .selectFrom("media")
        .where("offerId", "=", id)
        .where("addedBy", "is", null)
        .where("state", "<>", "rejected")
        .select("id")
        .forUpdate()
        .execute();
      const given = new Set(ids);
      if (given.size !== ids.length || ids.length !== rows.length || !rows.every((row) => given.has(row.id))) {
        throw new AppError("BAD_REQUEST", {
          fields: { ids: "Send every photo of the offer once" },
          problems: { ids: { code: "wrong" } },
        });
      }
      await sql`
        update media set position = list.place - 1
        from unnest(${ids}::uuid[]) with ordinality as list(id, place)
        where media.id = list.id`.execute(trx);
      await offerChanged(trx, id);
      return { ids };
    });
  });

  app.delete("/media/:id", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    let files: AfterCommit | undefined;
    await change(request, async (trx, person) => {
      const item = await trx
        .selectFrom("media")
        .where("id", "=", id)
        .where("addedBy", "is", null)
        .where((eb) => eb.or([eb("rejectedReason", "is", null), eb("rejectedReason", "not in", KEPT_FILES)]))
        .select("offerId")
        .executeTakeFirst();
      if (!item) throw new AppError("NOT_FOUND");
      await ownOffer(trx, person, item.offerId);
      files = await removeMedia(trx, id);
    });
    await files?.();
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
    const person = signedIn(request);
    const { document, query } = await asAccount(db, person.id, async (trx) => {
      // Row rules decide who can see this row: its owner, or a reviewer with open access to it.
      const document = await trx
        .selectFrom("document")
        .where("id", "=", id)
        .where("state", "=", "ready")
        .select(["id", "accountId", "storageKey", "contentType", "pageCount"])
        .executeTakeFirst();
      if (!document) throw new AppError("NOT_FOUND");
      await audit(trx, person.id, "document.open", { type: "document", id }, null, {
        own: document.accountId === person.id,
      });
      if (document.accountId !== person.id)
        await recordSecurity(trx, request, "paper_opened", person.id, { document: id });
      const expires = Math.floor(Date.now() / 1000) + LINK_SECONDS;
      const sign = signature(id, person.id, expires).toString("base64url");
      return { document, query: `?expires=${expires}&sign=${sign}` };
    });
    const link = { url: `/v1/documents/${id}/file${query}`, seconds: LINK_SECONDS };
    if (document.accountId === person.id || document.contentType !== "application/pdf") return link;
    // A reviewer reads pictures of the pages. A file that cannot be drawn is still there to open.
    const count = Math.min(document.pageCount ?? 0, MOST_PAGES);
    const pages = Array.from({ length: count }, (_, index) => `/v1/documents/${id}/pages/${index + 1}${query}`);
    return count ? { ...link, pages } : link;
  });

  /** The paper of a signed link, if the person may still see it. */
  async function linked(request: FastifyRequest) {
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
    return document;
  }

  const inline = (reply: FastifyReply, type: string) =>
    reply
      .header("content-type", type)
      .header("content-disposition", "inline")
      .header("cache-control", "private, no-store")
      .header("content-security-policy", "default-src 'none'; sandbox");

  app.get("/documents/:id/file", async (request, reply) => {
    const document = await linked(request);
    const data = await openSealed(document.storageKey);
    return inline(reply, document.contentType ?? "application/octet-stream").send(data);
  });

  app.get("/documents/:id/pages/:page", async (request, reply) => {
    const { page } = z.object({ page: z.coerce.number().int().min(1) }).parse(request.params);
    const document = await linked(request);
    if (document.contentType !== "application/pdf") throw new AppError("NOT_FOUND");
    const picture = await pagePicture(decryptFile(await load(document.storageKey)), page);
    if (!picture) throw new AppError("NOT_FOUND");
    return inline(reply, "image/png").send(picture);
  });

  identityCheck(app);

  app.get("/me/verifications", async (request) => {
    const person = signedIn(request);
    const items = await db
      .selectFrom("verification")
      .where("accountId", "=", person.id)
      .select(["id", "kind", "provider", "result", "checkedAt", "expiresAt", "createdAt"])
      // While a case waits, its note says what the reviewers are to look for.
      .select(sql<string | null>`case when result <> 'pending' then note end`.as("note"))
      .select(sql<boolean>`organisation_id is not null`.as("forOffice"))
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
        /** A registration of the office, which stays with it. */
        forOffice: z.boolean().default(false),
      })
      .parse(request.body);
    if (NUMBERED.has(body.kind) && !body.reference) {
      throw new AppError("BAD_REQUEST", {
        fields: { reference: "Enter the registration number" },
        problems: { reference: { code: "needed" } },
      });
    }
    if (body.reference && NUMBERED.has(body.kind)) await knownFormat(db, body.kind, body.reference);
    const saved = await change(request, async (trx, person) => {
      const organisationId = body.forOffice ? await leads(trx, person.id) : null;
      if (body.forOffice && (!organisationId || body.kind === "identity")) throw new AppError("OFFICE_RIGHT");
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
        .where(sql<boolean>`organisation_id is not distinct from ${organisationId}::uuid`)
        .where("result", "=", "pending")
        .select(["id", "documentId", "reference", "level", "note", "supplierReference"])
        .forUpdate()
        .executeTakeFirst();
      if (waiting?.documentId === document.id && waiting.reference === (body.reference ?? null)) {
        return { id: waiting.id, kind: body.kind, result: "pending" };
      }
      // Another paper or number is another case: a decision on the old one must not pass the new one.
      if (waiting) {
        await trx
          .updateTable("verification")
          .set({ result: "expired", note: "replaced", checkedAt: now })
          .where("id", "=", waiting.id)
          .execute();
      }
      return trx
        .insertInto("verification")
        .values({
          accountId: person.id,
          organisationId,
          kind: body.kind,
          provider: "document_review",
          documentId: document.id,
          reference: body.reference ?? null,
          ...(body.kind === "identity" && (await cardCase(trx, person.id, waiting))),
        })
        .returning(["id", "kind", "result"])
        .executeTakeFirstOrThrow();
    });
    return reply.status(201).send(saved);
  });
}
