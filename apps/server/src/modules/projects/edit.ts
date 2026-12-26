import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { now, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, type Person, signedIn } from "../../http.ts";
import { publicChanged } from "../../public-change.ts";
import { settings } from "../../settings.ts";
import { rulesFor } from "../../state-rules.ts";
import { textProblems } from "../../words.ts";
import { checkVersion, OPEN, ownOffer } from "../offers.ts";
import { progressOf, registrationsOf, unitTypesOf } from "./shared.ts";

type Offer = Awaited<ReturnType<typeof ownOffer>>;

const wrong = (field: string, message: string, code = "wrong", values?: Record<string, number>) =>
  new AppError("BAD_REQUEST", {
    fields: { [field]: message },
    problems: { [field]: { code, ...(values && { values }) } },
  });

/** New texts are refused at once: no reviewer reads them before they are public. */
function refuseText(field: string, text: string | null) {
  const [problem] = textProblems(text ?? "");
  if (!problem) return;
  if (problem === "contact_details") throw wrong(field, "Leave out phone numbers, emails and links", "contact_in_text");
  throw wrong(field, "Change the marked words", "words");
}

async function full(trx: Trx, table: Table, offerId: string, field: string, most: number) {
  const rows = await trx.selectFrom(table).where("offerId", "=", offerId).select("id").execute();
  if (rows.length >= most) throw wrong(field, `At most ${most}`, "too_many", { most });
}

const whole = (most: number) => z.int().min(0).max(most).nullable().default(null);
const sqft = z
  .number()
  .positive()
  .max(1e7)
  .transform((value) => Math.round(value * 100) / 100);

const unitType = z
  .strictObject({
    name: z.string().trim().min(1).max(60),
    bedrooms: whole(50),
    carpetSqft: sqft,
    builtUpSqft: sqft.nullable().default(null),
    pricePaise: z.int().min(100).max(1e15).nullable().default(null),
    unitsTotal: z.int().min(1).max(100_000).nullable().default(null),
    unitsLeft: whole(100_000),
    planMediaId: z.uuid().nullable().default(null),
  })
  .superRefine((value, ctx) => {
    if (value.builtUpSqft !== null && value.builtUpSqft < value.carpetSqft) {
      const params = { code: "too_small", values: { least: value.carpetSqft } };
      ctx.addIssue({ code: "custom", path: ["builtUpSqft"], message: "Not less than the carpet area", params });
    }
    if (value.unitsLeft !== null && value.unitsTotal !== null && value.unitsLeft > value.unitsTotal) {
      const params = { code: "too_large", values: { most: value.unitsTotal } };
      ctx.addIssue({ code: "custom", path: ["unitsLeft"], message: "Not more than all of them", params });
    }
  });

const progressEntry = z.strictObject({
  stage: z.enum(["planned", "foundation", "structure", "finishing", "ready"]),
  percent: whole(100),
  note: z.string().trim().max(1000).nullable().default(null),
  happenedOn: z.iso.date(),
  mediaIds: z.array(z.uuid()).max(20).default([]),
});

const registration = z.strictObject({
  number: z.string().trim().min(4).max(60),
  covers: z.string().trim().max(120).nullable().default(null),
  endsOn: z.iso.date().nullable().default(null),
});

/** The offer's own photos and plans, not those of our staff. */
async function ownMedia(trx: Trx, offerId: string, ids: string[], kinds: ("photo" | "photo_360" | "floor_plan")[]) {
  if (!ids.length) return true;
  const found = await trx
    .selectFrom("media")
    .where("offerId", "=", offerId)
    .where("addedBy", "is", null)
    .where("kind", "in", kinds)
    .where("id", "in", ids)
    .select("id")
    .execute();
  return found.length === new Set(ids).size;
}

async function saveUnitType(trx: Trx, offer: Offer, body: z.infer<typeof unitType>, id?: string) {
  refuseText("name", body.name);
  const old = id
    ? await trx
        .selectFrom("projectUnitType")
        .where("offerId", "=", offer.id)
        .where("id", "=", id)
        .select(["pricePaise", "priceOn", "unitsLeft", "leftOn"])
        .executeTakeFirst()
    : undefined;
  if (id && !old) throw new AppError("NOT_FOUND");
  if (!id) await full(trx, "projectUnitType", offer.id, "name", settings.project.unitTypes);
  const twin = await trx
    .selectFrom("projectUnitType")
    .where("offerId", "=", offer.id)
    .where("name", "=", body.name)
    .select("id")
    .executeTakeFirst();
  if (twin && twin.id !== id) throw wrong("name", "Another unit type has this name", "unit_type_twin");
  if (!(await ownMedia(trx, offer.id, body.planMediaId ? [body.planMediaId] : [], ["floor_plan", "photo"]))) {
    throw wrong("planMediaId", "Choose a plan from this offer", "wrong_choice");
  }
  // A number keeps its date until it changes.
  const dated = <Value>(value: number | null, was: number | null | undefined, on: Value) =>
    value === null ? null : value === was && on ? on : now;
  const row = {
    ...body,
    priceOn: dated(body.pricePaise, old?.pricePaise, old?.priceOn),
    leftOn: dated(body.unitsLeft, old?.unitsLeft, old?.leftOn),
  };
  if (id) {
    await trx
      .updateTable("projectUnitType")
      .set({ ...row, updatedAt: now })
      .where("id", "=", id)
      .execute();
  } else {
    await trx
      .insertInto("projectUnitType")
      .values({ ...row, offerId: offer.id })
      .execute();
  }
}

async function saveProgress(trx: Trx, offer: Offer, body: z.infer<typeof progressEntry>, id?: string) {
  const { mediaIds, ...entry } = body;
  refuseText("note", entry.note);
  if (entry.happenedOn > new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })) {
    throw wrong("happenedOn", "Choose a date that has passed", "time_past");
  }
  if (!(await ownMedia(trx, offer.id, mediaIds, ["photo", "photo_360"]))) {
    throw wrong("mediaIds", "Choose photos of this offer", "wrong_choice");
  }
  if (mediaIds.length) {
    const taken = await trx
      .selectFrom("media")
      .where("id", "in", mediaIds)
      .where("progressId", "is not", null)
      .$if(id !== undefined, (query) => query.where("progressId", "!=", id!))
      .select("id")
      .executeTakeFirst();
    if (taken)
      throw wrong("mediaIds", "A photo is part of another entry already. Take it out there first.", "photo_used");
  }
  let entryId = id;
  if (entryId) {
    const done = await trx
      .updateTable("projectProgress")
      .set(entry)
      .where("offerId", "=", offer.id)
      .where("id", "=", entryId)
      .returning("id")
      .executeTakeFirst();
    if (!done) throw new AppError("NOT_FOUND");
    await trx.updateTable("media").set({ progressId: null }).where("progressId", "=", entryId).execute();
  } else {
    await full(trx, "projectProgress", offer.id, "stage", settings.project.progress);
    ({ id: entryId } = await trx
      .insertInto("projectProgress")
      .values({ ...entry, offerId: offer.id })
      .returning("id")
      .executeTakeFirstOrThrow());
  }
  if (mediaIds.length) {
    await trx.updateTable("media").set({ progressId: entryId }).where("id", "in", mediaIds).execute();
  }
}

async function saveRegistration(trx: Trx, offer: Offer, body: z.infer<typeof registration>, id?: string) {
  refuseText("covers", body.covers);
  const { stateCode } = await trx
    .selectFrom("property")
    .where("id", "=", offer.propertyId)
    .select("stateCode")
    .executeTakeFirstOrThrow();
  const format = (await rulesFor(trx, stateCode))?.rules.registrationFormat.project;
  // Without a format of the state the number is free text like any other.
  if (!format) refuseText("number", body.number);
  else if (!new RegExp(format).test(body.number)) {
    throw wrong("number", "This does not look like a registration number of this state", "registration_format");
  }
  if (!id) await full(trx, "projectRegistration", offer.id, "number", settings.project.registrations);
  const twin = await trx
    .selectFrom("projectRegistration")
    .where("offerId", "=", offer.id)
    .where("number", "=", body.number)
    .select("id")
    .executeTakeFirst();
  if (twin && twin.id !== id) throw wrong("number", "This number is in the list already", "registration_twin");
  if (!id) {
    await trx
      .insertInto("projectRegistration")
      .values({ ...body, offerId: offer.id })
      .execute();
    return;
  }
  const done = await trx
    .updateTable("projectRegistration")
    .set(body)
    .where("offerId", "=", offer.id)
    .where("id", "=", id)
    .returning("id")
    .executeTakeFirst();
  if (!done) throw new AppError("NOT_FOUND");
}

type Table = "projectUnitType" | "projectProgress" | "projectRegistration";

/** The seller's own offer, if it is that of a builder for a whole project. */
async function builderOffer(trx: Trx, person: Person, id: string) {
  const offer = await ownOffer(trx, person, id);
  const { type } = await trx
    .selectFrom("property")
    .where("id", "=", offer.propertyId)
    .select("type")
    .executeTakeFirstOrThrow();
  if (type !== "project" || offer.sellerRole !== "builder") throw new AppError("NOT_ALLOWED");
  return offer;
}

async function listing(trx: Trx, offer: Offer) {
  const { version } = await trx
    .selectFrom("offer")
    .where("id", "=", offer.id)
    .select("version")
    .executeTakeFirstOrThrow();
  return {
    version,
    unitTypes: await unitTypesOf(trx, offer.id),
    progress: await progressOf(trx, offer.id, settings.project.progress, false),
    registrations: await registrationsOf(trx, offer.id),
    limits: settings.project,
  };
}

function changeProject(request: FastifyRequest, id: string, work: (trx: Trx, offer: Offer) => Promise<unknown>) {
  return change(request, async (trx, person) => {
    const offer = await builderOffer(trx, person, id);
    checkVersion(request, offer.version);
    if (!(OPEN as readonly string[]).includes(offer.status)) throw new AppError("WRONG_STEP");
    await work(trx, offer);
    await trx
      .updateTable("offer")
      .set((eb) => ({ updatedAt: now, version: eb("version", "+", 1) }))
      .where("id", "=", id)
      .execute();
    if (offer.status === "live") await publicChanged(trx, [offer.propertyId]);
    return listing(trx, offer);
  });
}

export function editProject(app: FastifyInstance) {
  const { db } = app;

  app.get("/offers/:id/project", async (request) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    return db.transaction().execute(async (trx) => listing(trx, await builderOffer(trx, person, id)));
  });

  /** Each list of the project: what an entry holds and how it is saved. */
  const list = <Body>(
    table: Table,
    schema: z.ZodType<Body>,
    save: (trx: Trx, offer: Offer, body: Body, id?: string) => Promise<void>,
  ) => ({
    table,
    prepare: (input: unknown) => {
      const body = schema.parse(input);
      return (trx: Trx, offer: Offer, id?: string) => save(trx, offer, body, id);
    },
  });
  const LISTS = {
    "unit-types": list("projectUnitType", unitType, saveUnitType),
    progress: list("projectProgress", progressEntry, saveProgress),
    registrations: list("projectRegistration", registration, saveRegistration),
  };
  const listParam = idParam.extend({ list: z.enum(["unit-types", "progress", "registrations"]) });
  const itemParam = listParam.extend({ item: z.uuid() });

  app.post("/offers/:id/project/:list", { config: { who: "active" } }, async (request) => {
    const { id, list } = listParam.parse(request.params);
    signedIn(request);
    const save = LISTS[list].prepare(request.body);
    return changeProject(request, id, (trx, offer) => save(trx, offer));
  });
  app.put("/offers/:id/project/:list/:item", { config: { who: "active" } }, async (request) => {
    const { id, list, item } = itemParam.parse(request.params);
    signedIn(request);
    const save = LISTS[list].prepare(request.body);
    return changeProject(request, id, (trx, offer) => save(trx, offer, item));
  });
  app.delete("/offers/:id/project/:list/:item", { config: { who: "active" } }, async (request) => {
    const { id, list, item } = itemParam.parse(request.params);
    signedIn(request);
    return changeProject(request, id, async (trx, offer) => {
      const gone = await trx
        .deleteFrom(LISTS[list].table)
        .where("offerId", "=", offer.id)
        .where("id", "=", item)
        .returning("id")
        .executeTakeFirst();
      if (!gone) throw new AppError("NOT_FOUND");
    });
  });
}
