/** What the programs of an office call with a key. The shapes here are also the written description. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { lock, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { idParam, limit, type Person } from "../../http.ts";
import { propertyInput } from "../../matching.ts";
import { sellsAs } from "../../office.ts";
import { cursor, exactTime, page } from "../../pages.ts";
import { ensureRoom } from "../../storage.ts";
import { newFile, startFile, uploadRoutes } from "../media.ts";
import {
  agreed,
  changeProperty,
  closeOffer,
  confirmAvailability,
  INTENTS,
  propertyChange,
  saveOffer,
  submitOffer,
  terms,
  updateTerms,
} from "../offers.ts";
import { asKey, type Key } from "./keys.ts";

const reference = z.string().trim().min(1).max(100);

const listingIn = z.strictObject({
  reference,
  intent: z.enum(INTENTS),
  sellerRole: z.enum(["broker", "builder"]),
  property: propertyInput.optional(),
  propertyId: z.uuid().optional(),
  different: z.boolean().default(false),
  terms: terms.partial().default({}),
  publicPlace: z.string().max(20),
});

const changes = z.strictObject({ terms: terms.partial().default({}), property: propertyChange.optional() });
const closing = z.object({ reason: z.enum(["sold", "let", "withdrawn"]) });

const listing = z.object({
  id: z.uuid(),
  reference: z.string().nullable(),
  propertyId: z.uuid(),
  intent: z.string(),
  status: z.string(),
  pricePaise: z.int().nullable(),
  type: z.string(),
  typedAddress: z.string(),
  updatedAt: z.iso.datetime(),
});

const lead = z.object({
  id: z.uuid(),
  listingId: z.uuid(),
  reference: z.string().nullable(),
  state: z.string(),
  closedReason: z.string().nullable(),
  waits: z.boolean(),
  buyerName: z.string(),
  responsibleName: z.string(),
  firstAt: z.iso.datetime(),
  lastMessageAt: z.iso.datetime().nullable(),
});

const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  after: cursor.optional(),
});

const pageOf = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), next: z.string().nullable() });

export const SHAPES = [
  {
    request: "POST /v1/partner/listings",
    right: "listings.write",
    sends: listingIn,
    answers: z.object({
      created: z.boolean(),
      listing,
      /** For a known reference: what was sent and is not so in the listing. Nothing was changed. */
      differs: z.array(z.string()).optional(),
    }),
  },
  { request: "PATCH /v1/partner/listings/{id}", right: "listings.write", sends: changes, answers: listing },
  { request: "POST /v1/partner/listings/{id}/submit", right: "listings.write", answers: listing },
  { request: "POST /v1/partner/listings/{id}/confirm", right: "listings.write", answers: listing },
  { request: "POST /v1/partner/listings/{id}/close", right: "listings.write", sends: closing, answers: listing },
  {
    request: "POST /v1/partner/listings/{id}/photos",
    right: "listings.write",
    sends: newFile,
    answers: z.object({ id: z.uuid(), state: z.string(), offset: z.int(), upload: z.string() }),
  },
  { request: "GET /v1/partner/listings", right: "listings.read", sends: pageQuery, answers: pageOf(listing) },
  { request: "GET /v1/partner/listings/{reference}", right: "listings.read", answers: listing },
  { request: "GET /v1/partner/leads", right: "leads.read", sends: pageQuery, answers: pageOf(lead) },
] as const;

const iso = (value: Date | null) => value?.toISOString() ?? null;

const officeListings = (trx: Trx, key: Key) =>
  trx
    .selectFrom("offer")
    .innerJoin("property", "property.id", "offer.propertyId")
    .where("offer.organisationId", "=", key.officeId)
    .where(sellsAs("offer", key.personId, "list"))
    .select([
      "offer.id",
      "offer.partnerReference as reference",
      "offer.propertyId",
      "offer.intent",
      "offer.status",
      "offer.pricePaise",
      "property.type",
      "property.typedAddress",
      "offer.updatedAt",
      "offer.createdAt",
    ]);

type Row = Awaited<ReturnType<ReturnType<typeof officeListings>["executeTakeFirstOrThrow"]>>;
const shown = (row: Row) => listing.parse({ ...row, updatedAt: iso(row.updatedAt as unknown as Date) });

/** The names of the sent fields that the listing holds otherwise. */
async function differences(trx: Trx, offerId: string, sent: z.infer<typeof listingIn>) {
  const offer = await trx.selectFrom("offer").where("id", "=", offerId).selectAll().executeTakeFirstOrThrow();
  const property = await trx
    .selectFrom("property")
    .where("id", "=", offer.propertyId)
    .selectAll()
    .executeTakeFirstOrThrow();
  const { area, details, identity, boundary, ...facts }: Partial<NonNullable<typeof sent.property>> =
    sent.property ?? {};
  const kept = property.details as Record<string, unknown> & { area?: unknown; identity?: Record<string, unknown> };
  const outline = property.boundaryGeojson as { coordinates: number[][][] } | null;
  const plain = (value: unknown) =>
    value instanceof Date
      ? value.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value as string | number | boolean | undefined);
  const differs = (given: object, held: Record<string, unknown>, prefix = "") =>
    Object.entries(given)
      .filter(([name, value]) => value !== undefined && name in held && plain(held[name] ?? null) !== plain(value))
      .map(([name]) => prefix + name);
  return [
    ...differs({ intent: sent.intent, sellerRole: sent.sellerRole, ...sent.terms }, offer),
    ...(sent.propertyId && sent.propertyId !== offer.propertyId ? ["propertyId"] : []),
    ...differs(facts, property, "property."),
    // Kept as a closed ring, which ends with its first corner again.
    ...differs({ boundary }, { boundary: outline?.coordinates[0]?.slice(0, -1) }, "property."),
    ...differs(area ?? {}, (kept.area ?? {}) as Record<string, unknown>, "property.area."),
    ...differs(details ?? {}, kept, "property.details."),
    ...differs(identity ?? {}, kept.identity ?? {}, "property.identity."),
  ];
}

export function interfaceRoutes(app: FastifyInstance) {
  const { db } = app;

  /** The same saving, checks, matching and consent as on the site. A known reference answers with what is there. */
  app.post("/partner/listings", { config: { who: "anyone" } }, async (request, reply) => {
    const saved = await asKey(db, request, "listings.write", async (trx, key) => {
      const body = listingIn.parse(request.body);
      if (Boolean(body.property) === Boolean(body.propertyId)) {
        throw new AppError("BAD_REQUEST", {
          fields: { property: "Send a property or its id" },
          problems: { property: { code: "wrong" } },
        });
      }
      await lock(trx, `partner|${key.officeId}|${body.reference}`);
      const find = () => officeListings(trx, key).where("offer.partnerReference", "=", body.reference);
      const known = await find().executeTakeFirst();
      if (known) return { created: false, listing: shown(known), differs: await differences(trx, known.id, body) };
      const yes = agreed(body.publicPlace);
      await limit(trx, `offer:${key.personId}`, 60, 86_400);
      const { id } = await saveOffer(trx, { id: key.personId } as Person, yes, body);
      await trx.updateTable("offer").set({ partnerReference: body.reference }).where("id", "=", id).execute();
      return { created: true, listing: shown(await find().executeTakeFirstOrThrow()) };
    });
    return reply.status(saved.created ? 201 : 200).send(saved);
  });

  /** A change of one listing of the office by its id, answered with the listing as it then is. */
  const onListing =
    (work: (trx: Trx, person: Person, id: string, body: unknown) => Promise<unknown>) =>
    async (request: FastifyRequest) =>
      asKey(db, request, "listings.write", async (trx, key) => {
        const { id } = idParam.parse(request.params);
        const find = () => officeListings(trx, key).where("offer.id", "=", id);
        if (!(await find().executeTakeFirst())) throw new AppError("NOT_FOUND");
        await work(trx, { id: key.personId } as Person, id, request.body);
        return shown(await find().executeTakeFirstOrThrow());
      });
  const open = { config: { who: "anyone" as const } };

  app.patch(
    "/partner/listings/:id",
    open,
    onListing(async (trx, person, id, sent) => {
      const body = changes.parse(sent);
      if (body.property) await changeProperty(trx, null, person, id, body.property);
      if (Object.keys(body.terms).length) await updateTerms(trx, person, id, body.terms);
    }),
  );
  app.post("/partner/listings/:id/submit", open, onListing(submitOffer));
  app.post("/partner/listings/:id/confirm", open, onListing(confirmAvailability));
  app.post(
    "/partner/listings/:id/close",
    open,
    onListing((trx, person, id, sent) => closeOffer(trx, person, id, closing.parse(sent).reason)),
  );

  app.post("/partner/listings/:id/photos", open, async (request, reply) => {
    await ensureRoom(db);
    const saved = await asKey(db, request, "listings.write", async (trx, key) => {
      const { id } = idParam.parse(request.params);
      const body = newFile.parse(request.body);
      if (!(await officeListings(trx, key).where("offer.id", "=", id).executeTakeFirst())) {
        throw new AppError("NOT_FOUND");
      }
      const made = await startFile(trx, { id: key.personId } as Person, id, body);
      return { ...made, upload: `/v1/partner/uploads/media/${made.id}` };
    });
    return reply.status(201).send(saved);
  });

  // The bytes of a photo, with the same key.
  uploadRoutes(app, "/partner/uploads", {
    ...open,
    preHandler: async (request) => {
      request.person = await asKey(
        db,
        request,
        "listings.write",
        async (_trx, key) => ({ id: key.personId }) as Person,
      );
    },
  });

  app.get("/partner/listings", async (request) =>
    asKey(db, request, "listings.read", async (trx, key) => {
      const { limit: size, after } = pageQuery.parse(request.query);
      let query = officeListings(trx, key)
        .select(exactTime("offer.createdAt").as("cursorAt"))
        .orderBy("offer.createdAt")
        .orderBy("offer.id")
        .limit(size + 1);
      if (after)
        query = query.where(sql<boolean>`(offer.created_at, offer.id) > (${after.at}::timestamptz, ${after.id}::uuid)`);
      const { items, next } = page(await query.execute(), size);
      return { items: items.map(shown), next };
    }),
  );

  app.get("/partner/listings/:reference", async (request) =>
    asKey(db, request, "listings.read", async (trx, key) => {
      const given = z.object({ reference }).parse(request.params);
      const row = await officeListings(trx, key)
        .where("offer.partnerReference", "=", given.reference)
        .executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      return shown(row);
    }),
  );

  /** The enquiries of the office as its lead list shows them: names and states, no contacts and no messages. */
  app.get("/partner/leads", async (request) => {
    return asKey(db, request, "leads.read", async (trx, key) => {
      const { limit: size, after } = pageQuery.parse(request.query);
      const { rows } = await sql<{
        id: string;
        cursorAt: string;
        firstAt: Date;
        lastMessageAt: Date | null;
      }>`
        select conversation.id, conversation.offer_id as listing_id, offer.partner_reference as reference,
          coalesce(lead.state, 'new') as state, lead.closed_reason,
          coalesce(lead.state, 'new') <> 'closed' and coalesce(conversation.buyer_id = (
            select m.sender_id from message m where m.conversation_id = conversation.id
            order by m.sequence desc limit 1), false) as waits,
          buyer.display_name as buyer_name, seller.display_name as responsible_name,
          conversation.created_at as first_at, conversation.last_message_at,
          ${exactTime("conversation.created_at")} as cursor_at
        from conversation
        join offer on offer.id = conversation.offer_id
        join account buyer on buyer.id = conversation.buyer_id
        join account seller on seller.id = conversation.seller_id
        left join lead on lead.conversation_id = conversation.id
        where conversation.organisation_id = ${key.officeId} and conversation.buyer_id <> ${key.personId}
          and ${sellsAs("conversation", key.personId, "chat")}
          and ${after ? sql`(conversation.created_at, conversation.id) > (${after.at}::timestamptz, ${after.id}::uuid)` : sql`true`}
        order by conversation.created_at, conversation.id limit ${size + 1}`.execute(trx);
      const { items, next } = page(rows, size);
      return {
        items: items.map((row) =>
          lead.parse({ ...row, firstAt: iso(row.firstAt), lastMessageAt: iso(row.lastMessageAt) }),
        ),
        next,
      };
    });
  });
}
