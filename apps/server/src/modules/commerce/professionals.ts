import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem, bySystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { decrypt, encrypt, newToken, sha256 } from "../../crypto.ts";
import { asAccount, type Db, lock, now, sql, type Trx } from "../../db.ts";
import { districtHi } from "../../districts.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, languageOf, limit, signedIn, staff } from "../../http.ts";
import { today } from "../../india.ts";
import { addressOf } from "../../limits.ts";
import { notify } from "../../notify.ts";
import { REACHABLE } from "../../restriction.ts";
import { settings } from "../../settings.ts";
import { sendText } from "../../sms.ts";
import { visibility } from "../../visibility.ts";
import { contact, ownContact } from "../identity.ts";

/** The partner's page of the website. The token stands after "#", so it reaches no server log. */
const ANSWER_PAGE = "expert-request";

export const MESSAGE = {
  en: (link: string) =>
    `Someone on ${env.SITE_NAME} asks for your help. See the request and answer within ${settings.partnerAnswerDays} days: ${link}`,
  hi: (link: string) =>
    `${env.SITE_NAME} पर किसी ने आपकी मदद माँगी है। अनुरोध देखें और ${settings.partnerAnswerDays} दिन में जवाब दें: ${link}`,
};

const fields = {
  kind: z.enum(["lawyer", "surveyor"]),
  name: z.string().trim().min(2).max(120),
  licence: z.string().trim().min(2).max(80),
  licenceEndsAt: z.iso.date(),
  contact,
  states: z
    .array(z.string().regex(/^[A-Z]{2}$/))
    .min(1)
    .max(40),
  languages: z
    .array(z.string().regex(/^[a-z]{2,3}$/))
    .min(1)
    .max(10),
  paysUs: z.boolean(),
};
const reason = z.string().trim().min(5).max(500);

/** Partners a request can really reach today. */
const reachable = (db: Db | Trx) =>
  db
    .selectFrom("professional")
    .where("active", "=", true)
    .where("contactEncrypted", "is not", null)
    .where("licenceEndsAt", ">=", today);

export function professionals(app: FastifyInstance) {
  const { db } = app;

  // Lawyers and surveyors ---------------------------------------------------

  app.get("/professionals", async (request) => {
    const { state, kind } = z
      .object({ state: z.string().length(2).default("CG"), kind: z.enum(["lawyer", "surveyor"]).optional() })
      .parse(request.query);
    const items = await reachable(db)
      .where(sql<boolean>`${state} = any(states)`)
      .$if(kind !== undefined, (query) => query.where("kind", "=", kind!))
      .select(["id", "kind", "name", "licence", "licenceEndsAt", "languages", "paysUs", "checkedAt"])
      // People who pay us are never placed first.
      .orderBy("paysUs")
      .orderBy("name")
      .limit(100)
      .execute();
    const served = await reachable(db)
      .select(sql<string>`unnest(states)`.as("state"))
      .distinct()
      .orderBy("state")
      .execute();
    return { items, available: items.length > 0, states: served.map((row) => row.state) };
  });

  app.get("/me/referrals", async (request) => {
    const person = signedIn(request);
    const items = await db
      .selectFrom("referral")
      .innerJoin("professional", "professional.id", "referral.professionalId")
      .where("referral.accountId", "=", person.id)
      // A request that could not be sent never reached anyone. Those from before consent was asked stay.
      .where((eb) => eb.or([eb("referral.sentAt", "is not", null), eb("referral.consentAt", "is", null)]))
      .select([
        "referral.id",
        "referral.status",
        "referral.createdAt",
        "referral.sentAt",
        "referral.answeredAt",
        "referral.answerEndsAt",
        "referral.paymentDisclosed",
        "professional.name",
        "professional.kind",
      ])
      .orderBy("referral.createdAt", "desc")
      .execute();
    return { items };
  });

  app.post("/referrals", async (request, reply) => {
    const body = z
      .object({
        professionalId: z.uuid(),
        propertyId: z.uuid().optional(),
        understoodPayment: z.boolean(),
        consent: z.boolean().default(false),
      })
      .parse(request.body);
    if (!body.consent) {
      throw new AppError("BAD_REQUEST", {
        fields: { consent: "Agree that your details are sent to this person" },
        problems: { consent: { code: "needed" } },
      });
    }
    await limit(db, `referral:${signedIn(request).id}`, 10, 86_400);
    const saved = await change(request, async (trx, person) => {
      const professional = await reachable(trx)
        .where("id", "=", body.professionalId)
        .select(["id", "paysUs", "states"])
        .executeTakeFirst();
      if (!professional) throw new AppError("NOT_FOUND");
      if (professional.paysUs && !body.understoodPayment) throw new AppError("DISCLOSURE_NEEDED");
      await lock(trx, `referral:${person.id}`);
      const waiting = await trx
        .selectFrom("referral")
        .where("accountId", "=", person.id)
        .where("professionalId", "=", professional.id)
        .where("status", "=", "requested")
        .where("answerEndsAt", ">", now)
        .select("id")
        .executeTakeFirst();
      if (waiting) throw new AppError("WRONG_STEP");
      if (body.propertyId && (await visibility(trx, body.propertyId)).page !== "public") {
        const own = await trx
          .selectFrom("offer")
          .where("propertyId", "=", body.propertyId)
          .where("sellerId", "=", person.id)
          .select("id")
          .limit(1)
          .executeTakeFirst();
        if (!own) throw new AppError("NOT_FOUND");
      }
      const property = body.propertyId ? await factsOf(trx, body.propertyId) : undefined;
      if (property && !professional.states.includes(property.stateCode)) {
        throw new AppError("BAD_REQUEST", {
          fields: { propertyId: "This person does not work in the state of the property" },
          problems: { propertyId: { code: "wrong_choice" } },
        });
      }
      return trx
        .insertInto("referral")
        .values({
          accountId: person.id,
          professionalId: professional.id,
          propertyId: body.propertyId ?? null,
          paymentDisclosed: professional.paysUs,
          consentAt: now,
          facts: JSON.stringify({ name: person.name, language: languageOf(request), property }),
        })
        .returning(["id", "status"])
        .executeTakeFirstOrThrow();
    });
    await deliver(db, saved.id, signedIn(request).id);
    return reply.status(201).send(saved);
  });

  // The partner has no account. The signed link in the message is the proof.

  app.post("/referrals/link", { config: { who: "anyone" } }, async (request) => {
    const { token } = z.object({ token: z.string().max(60) }).parse(request.body);
    await limit(db, `referral-answer:${addressOf(request)}`, 60, 3600);
    return shown(db, await byToken(db, token));
  });

  app.post("/referrals/answer", { config: { who: "anyone" } }, async (request) => {
    const { token, accept } = z.object({ token: z.string().max(60), accept: z.boolean() }).parse(request.body);
    await limit(db, `referral-answer:${addressOf(request)}`, 60, 3600);
    const status = accept ? "accepted" : "declined";
    const found = await db.transaction().execute(async (trx) => {
      const referral = await byToken(trx, token);
      // The same answer again, after a lost reply, changes nothing.
      if (referral.status === status) return referral;
      if (referral.status !== "requested") throw new AppError("WRONG_STEP");
      await asSystem(() =>
        trx.updateTable("referral").set({ status, answeredAt: now }).where("id", "=", referral.id).execute(),
      );
      return { ...referral, status };
    });
    return shown(db, found);
  });

  app.get("/staff/professionals", async (request) => {
    staff(request, "admin");
    const rows = await db
      .selectFrom("professional")
      .select(["id", "kind", "name", "licence", "licenceEndsAt", "states", "languages", "paysUs", "active"])
      .select(["checkedAt", "contactEncrypted"])
      .orderBy("name")
      .limit(500)
      .execute();
    return {
      items: rows.map(({ contactEncrypted, ...row }) => ({
        ...row,
        contact: contactEncrypted ? decrypt(contactEncrypted) : null,
      })),
    };
  });

  app.post("/staff/professionals", async (request, reply) => {
    staff(request, "admin");
    const body = z.object({ ...fields, reason }).parse(request.body);
    const { reason: why, contact: to, ...values } = body;
    const saved = await change(request, async (trx, person) => {
      const row = await trx
        .insertInto("professional")
        .values({
          ...values,
          stateCode: values.states[0]!,
          contactEncrypted: encrypt(to.value),
          checkedAt: now,
          active: true,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "professional.add", { type: "professional", id: row.id }, why);
      return row;
    });
    return reply.status(201).send(saved);
  });

  app.patch("/staff/professionals/:id", async (request) => {
    staff(request, "admin");
    const { id } = idParam.parse(request.params);
    const body = z
      .object({ ...fields, active: z.boolean() })
      .partial()
      .extend({ reason })
      .refine((value) => Object.keys(value).length > 1, "Nothing to change")
      .parse(request.body);
    const { reason: why, contact: to, ...values } = body;
    return change(request, async (trx, person) => {
      const row = await trx
        .updateTable("professional")
        .set({
          ...values,
          ...(values.states && { stateCode: values.states[0]! }),
          ...(to && { contactEncrypted: encrypt(to.value) }),
          ...((values.licence || values.licenceEndsAt) && { checkedAt: now }),
        })
        .where("id", "=", id)
        .returning("id")
        .executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await audit(trx, person.id, "professional.change", { type: "professional", id }, why);
      return row;
    });
  });
}

/** Only what a partner needs to say yes or no: no address, no pin, no unit number. */
async function factsOf(trx: Trx, propertyId: string) {
  const property = await trx
    .selectFrom("property")
    .innerJoin("locality", "locality.id", "property.localityId")
    .where("property.id", "=", propertyId)
    .select([
      "property.type",
      "property.areaSqft",
      "property.stateCode",
      "locality.nameEn as locality",
      "locality.nameHi as localityHi",
      "locality.district",
    ])
    .executeTakeFirst();
  if (!property) throw new AppError("NOT_FOUND");
  return { ...property, districtHi: await districtHi(trx, property.stateCode, property.district) };
}

/**
 * Sends the link, outside of any transaction. Only the request that sets the link sends it,
 * so a repeated one never makes a second message. A request that cannot be sent is cancelled.
 */
const deliver = bySystem(handOver);
async function handOver(db: Db, id: string, buyerId: string) {
  const token = newToken();
  const claimed = await db
    .updateTable("referral")
    .set({
      answerHash: sha256(token),
      answerEndsAt: sql`now() + make_interval(days => ${settings.partnerAnswerDays})`,
    })
    .where("id", "=", id)
    .where("status", "=", "requested")
    .where("answerHash", "is", null)
    .returning("professionalId")
    .executeTakeFirst();
  if (!claimed) {
    const earlier = await db.selectFrom("referral").where("id", "=", id).select("sentAt").executeTakeFirst();
    if (earlier?.sentAt) return;
    throw new AppError("TRY_LATER");
  }
  const partner = await db
    .selectFrom("professional")
    .where("id", "=", claimed.professionalId)
    .select(["contactEncrypted", "languages"])
    .executeTakeFirstOrThrow();
  const language = partner.languages.includes("hi") && !partner.languages.includes("en") ? "hi" : "en";
  const link = `${env.SITE_URL}/${language}/${ANSWER_PAGE}#${token}`;
  try {
    await sendText(decrypt(partner.contactEncrypted!), MESSAGE[language](link), "referral_request", language);
  } catch {
    await db.updateTable("referral").set({ status: "cancelled" }).where("id", "=", id).execute();
    throw new AppError("TRY_LATER");
  }
  await db.transaction().execute(async (trx) => {
    await trx.updateTable("referral").set({ sentAt: now }).where("id", "=", id).execute();
    await notify(trx, buyerId, "messages", "referral_sent", `referral:${id}`);
  });
}

/** The request behind a link that still works: not ended, partner still listed, buyer still there. */
const byToken = bySystem(findByToken);
async function findByToken(db: Db | Trx, token: string) {
  const referral = await db
    .selectFrom("referral")
    .innerJoin("professional", "professional.id", "referral.professionalId")
    .innerJoin("account", "account.id", "referral.accountId")
    .where("referral.answerHash", "=", sha256(token))
    .select([
      "referral.id",
      "referral.accountId",
      "referral.status",
      "referral.facts",
      "referral.answerEndsAt",
      "professional.kind",
      "account.status as buyer",
      sql<boolean>`referral.answer_ends_at > now() and professional.active`.as("open"),
    ])
    .forUpdate("referral")
    .executeTakeFirst();
  if (!referral) throw new AppError("NOT_FOUND");
  if (!referral.open || referral.status === "cancelled" || !REACHABLE.includes(referral.buyer)) {
    throw new AppError("WRONG_STEP");
  }
  return referral;
}

/** The buyer's phone and email are shown only to a partner who has said yes. */
async function shown(db: Db, referral: Awaited<ReturnType<typeof byToken>>) {
  const { kind, status, facts, answerEndsAt, accountId } = referral;
  const buyer = status === "accepted" ? await asAccount(db, accountId, ownContact) : null;
  return { kind, status, facts, answerEndsAt, buyer };
}
