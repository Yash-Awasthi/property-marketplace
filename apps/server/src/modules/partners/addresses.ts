import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { encrypt, newToken } from "../../crypto.ts";
import { asAccount, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { idParam, limit, requireFresh, signedIn } from "../../http.ts";
import { EVENTS, outsideUrl, post } from "../../partner-events.ts";
import { leaderOf } from "./keys.ts";

const PER_OFFICE = 5;

const unproved = () =>
  new AppError("BAD_REQUEST", {
    fields: { url: "The address has to be https and answer with the text of our test message" },
    problems: { url: { code: "wrong" } },
  });

const room = async (trx: Trx, office: string) => {
  const { n } = await asSystem(() =>
    trx
      .selectFrom("partnerAddress")
      .where("organisationId", "=", office)
      .where("endedAt", "is", null)
      .select(sql<number>`count(*)::int`.as("n"))
      .executeTakeFirstOrThrow(),
  );
  if (n >= PER_OFFICE) {
    throw new AppError("BAD_REQUEST", {
      fields: { url: `An office has at most ${PER_OFFICE} addresses` },
      problems: { url: { code: "too_many", values: { most: PER_OFFICE } } },
    });
  }
};

/** The address shows that it is meant to hear from us: it answers with what we sent. */
async function proves(url: string, secret: string): Promise<boolean> {
  const challenge = newToken();
  try {
    const answer = await post(url, secret, challenge, JSON.stringify({ type: "address.check", challenge }));
    return answer.status === 200 && answer.body.includes(challenge);
  } catch {
    return false;
  }
}

export function addresses(app: FastifyInstance) {
  const { db } = app;

  app.get("/office/addresses", async (request) => {
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => {
      const office = await leaderOf(trx, person);
      const items = await trx
        .selectFrom("partnerAddress")
        .where("organisationId", "=", office)
        .where("endedAt", "is", null)
        .select(["id", "url", "events", "createdAt"])
        .orderBy("createdAt")
        .execute();
      // Events have no rule for offices of their own beyond this one.
      const failed = await trx
        .selectFrom("partnerEvent")
        .innerJoin("partnerAddress", "partnerAddress.id", "partnerEvent.addressId")
        .where("partnerAddress.organisationId", "=", office)
        .where("partnerAddress.endedAt", "is", null)
        .where("partnerEvent.givenUpAt", "is not", null)
        .select([
          "partnerEvent.id",
          "partnerEvent.addressId",
          "partnerEvent.kind",
          "partnerEvent.createdAt",
          "partnerEvent.givenUpAt",
          "partnerEvent.lastAnswer",
        ])
        .orderBy("partnerEvent.givenUpAt", "desc")
        .limit(20)
        .execute();
      return { items, failed, events: EVENTS };
    });
  });

  app.post("/office/addresses", { config: { who: "active" } }, async (request, reply) => {
    const person = requireFresh(request);
    const body = z
      .strictObject({ url: z.string().trim().max(500), events: z.array(z.enum(EVENTS)).min(1) })
      .parse(request.body);
    if (!outsideUrl(body.url)) throw unproved();
    const office = await asAccount(db, person.id, async (trx) => {
      const mine = await leaderOf(trx, person);
      await room(trx, mine);
      return mine;
    });
    await limit(db, `partner-address:${office}`, 10, 3600);
    const secret = `whs_${newToken()}`;
    if (!(await proves(body.url, secret))) throw unproved();
    const saved = await asAccount(db, person.id, async (trx) => {
      if ((await leaderOf(trx, person)) !== office) throw new AppError("OFFICE_RIGHT");
      await room(trx, office);
      const row = await asSystem(() =>
        trx
          .insertInto("partnerAddress")
          .values({
            organisationId: office,
            url: body.url,
            secretEncrypted: encrypt(secret),
            events: [...new Set(body.events)],
            createdBy: person.id,
          })
          .returning(["id", "url", "events", "createdAt"])
          .executeTakeFirstOrThrow(),
      );
      await audit(trx, person.id, "office.address", { type: "organisation", id: office }, null, { address: row.id });
      return row;
    });
    return reply.status(201).send({ ...saved, secret });
  });

  app.delete("/office/addresses/:id", { config: { who: "restricted" } }, async (request, reply) => {
    const person = requireFresh(request);
    const { id } = idParam.parse(request.params);
    await asAccount(db, person.id, async (trx) => {
      const office = await leaderOf(trx, person);
      await asSystem(async () => {
        const ended = await trx
          .updateTable("partnerAddress")
          .set({ endedAt: now })
          .where("id", "=", id)
          .where("organisationId", "=", office)
          .where("endedAt", "is", null)
          .returning("id")
          .executeTakeFirst();
        if (!ended) throw new AppError("NOT_FOUND");
        await trx
          .updateTable("partnerEvent")
          .set({ givenUpAt: now, nextTryAt: null })
          .where("addressId", "=", id)
          .where("deliveredAt", "is", null)
          .where("givenUpAt", "is", null)
          .execute();
      });
      await audit(trx, person.id, "office.address_end", { type: "organisation", id: office }, null, { address: id });
    });
    return reply.status(204).send();
  });
}
