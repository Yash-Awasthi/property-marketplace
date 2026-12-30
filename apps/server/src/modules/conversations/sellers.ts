import type { FastifyInstance } from "fastify";
import { asSystem } from "../../acting.ts";
import { now, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { idParam } from "../../http.ts";
import { numberKey } from "../../names.ts";
import { answerTime } from "../leads.ts";

interface Check {
  kind: string;
  reference: string | null;
  organisationId: string | null;
}
interface About {
  sellerRole: string;
  type: string;
  reraNumber: string | null;
  organisationId: string | null;
}

/**
 * Whether a check of the account or its office says something about this offer: the same office, the role, and for a
 * project its own number.
 */
function belongs(check: Check, offer: About) {
  if (check.organisationId && check.organisationId !== offer.organisationId) return false;
  if (check.kind === "identity") return true;
  if (offer.sellerRole === "broker") return check.kind === "rera_agent";
  if (offer.sellerRole !== "builder") return false;
  if (check.kind === "business") return true;
  if (check.kind !== "rera_project" || offer.type !== "project") return false;
  return Boolean(check.reference && offer.reraNumber && numberKey(check.reference) === numberKey(offer.reraNumber));
}

export function sellers(app: FastifyInstance) {
  const { db } = app;

  app.get("/sellers/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const account = await db
      .selectFrom("account")
      .where("id", "=", id)
      .where("status", "in", ["active", "restricted"])
      .select(["id", "displayName as name", "createdAt as since", answerTime(id).as("answerMinutes")])
      .select([
        sql<boolean>`verified_seller(id)`.as("verified"),
        sql<number>`(select deals from confirmed_deals(id))`.as("deals"),
      ])
      .executeTakeFirst();
    const offers = await db
      .selectFrom("offer")
      .innerJoin("property", "property.id", "offer.propertyId")
      .where("offer.sellerId", "=", id)
      .where("offer.status", "=", "live")
      .select([
        "offer.id",
        "offer.propertyId",
        "offer.intent",
        "offer.pricePaise",
        "offer.sellerRole",
        "offer.organisationId",
        sql<string | null>`office_name(offer.organisation_id)`.as("office"),
        "property.type",
        "property.typedAddress",
        "property.areaSqft",
        sql<string | null>`property.details -> 'identity' ->> 'reraNumber'`.as("reraNumber"),
      ])
      .orderBy("offer.publishedAt", "desc")
      .limit(50)
      .execute();
    // Only people who offer something have a public page.
    if (!account || !offers.length) throw new AppError("NOT_FOUND");
    const offices = [...new Set(offers.flatMap((offer) => offer.organisationId ?? []))];
    const passed = await asSystem(() =>
      db
        .selectFrom("verification")
        .where((eb) =>
          eb.or([
            eb.and([eb("accountId", "=", id), eb("organisationId", "is", null)]),
            ...(offices.length ? [eb("organisationId", "in", offices)] : []),
          ]),
        )
        .where("result", "=", "passed")
        .where("revokedAt", "is", null)
        .where((eb) => eb.or([eb("expiresAt", "is", null), eb("expiresAt", ">", now)]))
        .select(["kind", "provider", "checkedAt", "expiresAt", "reference", "organisationId"])
        .orderBy("kind")
        .orderBy("createdAt", "desc")
        .execute(),
    );
    // The newest of each kind. The reference stays private.
    const badges = (wanted: (check: Check) => boolean) =>
      passed
        .filter(wanted)
        .filter((check, at, all) => all.findIndex((other) => other.kind === check.kind) === at)
        .map(({ reference: _, organisationId: __, ...check }) => check);
    const visible = db
      .selectFrom("review")
      .where("review.subjectId", "=", id)
      .where("review.hiddenAt", "is", null)
      .where("review.hiddenReason", "is", null);
    const reviews = await visible
      .innerJoin("account", "account.id", "review.authorId")
      .select([
        "review.id",
        "review.rating",
        "review.body",
        sql<string | null>`case when review.reply_hidden_at is null then review.reply end`.as("reply"),
        "review.createdAt",
        sql<string>`split_part(account.display_name, ' ', 1)`.as("author"),
      ])
      .orderBy("review.createdAt", "desc")
      .limit(20)
      .execute();
    const rating = await visible
      .select([sql<number | null>`round(avg(rating), 1)::float8`.as("average"), sql<number>`count(*)::int`.as("count")])
      .executeTakeFirstOrThrow();
    return {
      ...account,
      offers: offers.map(({ reraNumber, organisationId, ...offer }) => ({
        ...offer,
        checks: badges((check) => belongs(check, { ...offer, reraNumber, organisationId })),
      })),
      checks: badges((check) => offers.some((offer) => belongs(check, offer))),
      reviews,
      rating,
    };
  });
}
