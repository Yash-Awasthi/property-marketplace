/** What residents say about a place. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { asSystem } from "../acting.ts";
import { keyedHash } from "../crypto.ts";
import { type Db, now, sql, type Trx } from "../db.ts";
import { AppError } from "../errors.ts";
import { change, idParam, signedIn } from "../http.ts";
import { limit } from "../limits.ts";
import { settings, switches } from "../settings.ts";
import { namesGroup, textProblems } from "../words.ts";
import { browserKnows } from "./identity.ts";
import { insideOf } from "./places.ts";

const RATED = ["water", "power", "noise", "roads", "safety", "transport"] as const;
type Rated = (typeof RATED)[number];
const EDITS_PER_DAY = 20;
const MONTH = 30 * 86_400;

const stars = z.int().min(1).max(5).nullable().default(null);
const year = z.int().min(1950).nullable().default(null);
const written = z
  .strictObject({
    water: stars,
    power: stars,
    noise: stars,
    roads: stars,
    safety: stars,
    transport: stars,
    body: z.string().trim().min(10).max(2000),
    lives: z.enum(["now", "before"]),
    fromYear: year,
    toYear: year,
  })
  .superRefine((value, ctx) => {
    const fault = (path: string, message: string, code: string, values = {}) =>
      ctx.addIssue({ code: "custom", path: [path], message, params: { code, values } });
    if (RATED.every((name) => value[name] === null)) fault("water", "Rate at least one thing", "needed");
    const most = new Date().getFullYear();
    for (const name of ["fromYear", "toYear"] as const) {
      if ((value[name] ?? 0) > most) fault(name, `Enter ${most} or less`, "too_large", { most });
    }
    if (value.fromYear && value.toYear && value.toYear < value.fromYear) {
      fault("toYear", `Enter ${value.fromYear} or more`, "too_small", { least: value.fromYear });
    }
  });

function isOpen() {
  if (!switches.placeReviews) throw new AppError("SWITCHED_OFF");
}

function checkWords(text: string) {
  const [problem] = textProblems(text);
  if (!problem) return;
  const contact = problem === "contact_details";
  throw new AppError("BAD_REQUEST", {
    fields: { body: contact ? "Leave out phone numbers, emails and links" : "Change the marked words" },
    problems: { body: { code: contact ? "contact_in_text" : "words" } },
  });
}

async function placeExists(db: Db | Trx, id: string) {
  const found = await db.selectFrom("locality").where("id", "=", id).select("id").executeTakeFirst();
  if (!found) throw new AppError("NOT_FOUND");
}

/** `listing` needs an offer in the place that passed its checks. Nothing here shows that a person is near. */
async function knownBy(trx: Trx, accountId: string, localityId: string) {
  const offer = await asSystem(() =>
    trx
      .selectFrom("offer")
      .innerJoin("property", "property.id", "offer.propertyId")
      .where("offer.sellerId", "=", accountId)
      .where("offer.publishedAt", "is not", null)
      .where("offer.status", "!=", "removed")
      .where("property.localityId", "in", insideOf(localityId))
      .select("offer.id")
      .limit(1)
      .executeTakeFirst(),
  );
  return offer ? ("listing" as const) : ("own_word" as const);
}

/**
 * The mark of sign-in is kept for each account, so accounts of one browser are found by the marks it
 * carries, and share the value of the first of them.
 */
async function browserOf(trx: Trx, request: FastifyRequest, me: string, localityId: string) {
  const others = await asSystem(() =>
    trx
      .selectFrom("localityReview")
      .where("localityId", "=", localityId)
      .where("authorId", "!=", me)
      .select(["authorId", "browser"])
      .orderBy("createdAt")
      .execute(),
  );
  const linked = others.find((row) => row.browser && browserKnows(request, row.authorId));
  const value = linked?.browser ?? (browserKnows(request, me) ? keyedHash(`review-browser:${me}`) : null);
  const same = value ? others.filter((row) => row.browser?.equals(value)).length : 0;
  return { browser: value, tooMany: same >= settings.placeReviews.perBrowser };
}

const OWN = [
  "id",
  ...RATED,
  "body",
  "lives",
  "fromYear",
  "toYear",
  "knownBy",
  "state",
  "hiddenReason",
  "createdAt",
] as const;

const ownOf = (db: Db | Trx, localityId: string, authorId: string) =>
  db.selectFrom("localityReview").where("localityId", "=", localityId).where("authorId", "=", authorId);

async function save(trx: Trx, request: FastifyRequest, me: string, localityId: string, body: z.infer<typeof written>) {
  const { db } = request.server;
  await placeExists(trx, localityId);
  await sql`select pg_advisory_xact_lock(hashtext(${`place-review:${localityId}`}))`.execute(trx);
  const old = await ownOf(trx, localityId, me).select(["state", "body"]).forUpdate().executeTakeFirst();
  // A staff decision stays. Otherwise a new text would undo it.
  if (old?.state === "hidden") throw new AppError("WRONG_STEP");
  const facts = {
    ...body,
    toYear: body.lives === "now" ? null : body.toYear,
    knownBy: await knownBy(trx, me, localityId),
  };
  if (old) {
    await limit(db, `place-review-edit:${me}`, EDITS_PER_DAY, 86_400);
    const waits = old.state === "waiting" || (old.body !== body.body && namesGroup(body.body));
    await trx
      .updateTable("localityReview")
      .set({ ...facts, state: waits ? "waiting" : "shown", updatedAt: now })
      .where("localityId", "=", localityId)
      .where("authorId", "=", me)
      .execute();
  } else {
    await limit(db, `place-review:${me}`, settings.placeReviews.perPersonMonth, MONTH);
    const { browser, tooMany } = await browserOf(trx, request, me, localityId);
    await trx
      .insertInto("localityReview")
      .values({
        ...facts,
        localityId,
        authorId: me,
        browser,
        state: tooMany || namesGroup(body.body) ? "waiting" : "shown",
      })
      .execute();
  }
  return ownOf(trx, localityId, me).select(OWN).executeTakeFirstOrThrow();
}

/** No average, and no rating from which one could be worked out, below the least number of ratings. */
async function publicList(db: Db, localityId: string) {
  const shown = db.selectFrom("localityReview").where("localityReview.localityId", "=", localityId);
  const visible = shown.where("localityReview.state", "=", "shown");
  const least = settings.placeReviews.leastForAverage;
  const totals = await visible
    .select([
      sql<number>`count(*)::int`.as("count"),
      ...RATED.map((name) =>
        sql<number | null>`case when count(${sql.ref(name)}) >= ${least}
          then round(avg(${sql.ref(name)}), 1)::float8 end`.as(name),
      ),
    ])
    .executeTakeFirstOrThrow();
  const { count, ...found } = totals as { count: number } & Record<Rated, number | null>;
  const rows = await visible
    .innerJoin("account", "account.id", "localityReview.authorId")
    .select([
      "localityReview.id",
      ...RATED.map((name) => `localityReview.${name}` as const),
      "localityReview.body",
      "localityReview.lives",
      "localityReview.fromYear",
      "localityReview.toYear",
      "localityReview.knownBy",
      "localityReview.createdAt",
      sql<string | null>`case when account.status <> 'deleted'
        then nullif(split_part(account.display_name, ' ', 1), '') end`.as("author"),
    ])
    .orderBy("localityReview.createdAt", "desc")
    .limit(50)
    .execute();
  const items = rows.map((row) => {
    const item = { ...row };
    for (const name of RATED) if (found[name] === null) item[name] = null;
    return item;
  });
  return { items, count, averages: found, leastForAverage: least };
}

export async function localityReviews(app: FastifyInstance) {
  const { db } = app;

  app.get("/localities/:id/reviews", { config: { reads: "page" } }, async (request) => {
    isOpen();
    const { id } = idParam.parse(request.params);
    await placeExists(db, id);
    return publicList(db, id);
  });

  app.get("/localities/:id/reviews/mine", async (request) => {
    isOpen();
    const person = signedIn(request);
    const { id } = idParam.parse(request.params);
    const review = await ownOf(db, id, person.id).select(OWN).executeTakeFirst();
    return { review: review ?? null };
  });

  app.put("/localities/:id/reviews/mine", { config: { who: "active" } }, async (request) => {
    isOpen();
    const { id } = idParam.parse(request.params);
    const body = written.parse(request.body);
    checkWords(body.body);
    return change(request, (trx, person) => save(trx, request, person.id, id, body));
  });

  app.delete("/localities/:id/reviews/mine", { config: { who: "restricted" } }, async (request, reply) => {
    isOpen();
    const { id } = idParam.parse(request.params);
    await change(request, async (trx, person) => {
      const old = await ownOf(trx, id, person.id).select("state").forUpdate().executeTakeFirst();
      if (!old) throw new AppError("NOT_FOUND");
      if (old.state === "hidden") throw new AppError("WRONG_STEP");
      await trx.deleteFrom("localityReview").where("localityId", "=", id).where("authorId", "=", person.id).execute();
    });
    return reply.status(204).send();
  });
}
