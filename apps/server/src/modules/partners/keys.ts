import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { keyedHashes, newToken, sha256 } from "../../crypto.ts";
import { asAccount, type Db, lock, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { idParam, limit, type Person, requireFresh, signedIn } from "../../http.ts";
import { addressOf } from "../../limits.ts";
import { leads, officeFor } from "../../office.ts";
import { PARTNER_KEY_SHOWN } from "../../partner-events.ts";
import { stateOf } from "../../restriction.ts";

const REQUESTS_PER_HOUR = 1000;
const KEYS_PER_OFFICE = 10;
export const RIGHTS = ["listings.write", "listings.read", "leads.read"] as const;
export type KeyRight = (typeof RIGHTS)[number];

/** The office that this person leads, locked, so that counts stay right. */
export async function leaderOf(trx: Trx, person: Person): Promise<string> {
  const office = await leads(trx, person.id);
  if (!office) throw new AppError("OFFICE_RIGHT");
  await lock(trx, `office|${office}`);
  return office;
}

export interface Key {
  id: string;
  personId: string;
  officeId: string;
}

/**
 * A key is 256 random bits, so a plain hash is enough and no change of our own keys ends it. Older ones were hashed
 * with HASH_KEY. They are written again when they are used, and are known by showing one letter less.
 */
const kept = (key: string) => ({ keyHash: sha256(key), shown: key.slice(0, PARTNER_KEY_SHOWN) });

/** Who a request with a key is from. Everything is looked up each time, so an ended key stops at once. */
async function useKey(db: Db, request: FastifyRequest, right: KeyRight): Promise<Key> {
  const token = /^Bearer (pk_[\w-]{20,100})$/.exec(request.headers.authorization ?? "")?.[1];
  const found = token
    ? await asSystem(() =>
        db
          .selectFrom("partnerKey")
          .innerJoin("organisation", "organisation.id", "partnerKey.organisationId")
          .innerJoin("account", "account.id", "partnerKey.createdBy")
          .where("partnerKey.keyHash", "in", [sha256(token), ...keyedHashes(token)])
          .where("partnerKey.endedAt", "is", null)
          .where("partnerKey.endsAt", ">", now)
          .where("organisation.closedAt", "is", null)
          .select([
            "partnerKey.id",
            "partnerKey.createdBy",
            "partnerKey.organisationId",
            "partnerKey.rights",
            "account.status",
            "account.deleteAfter",
          ])
          .executeTakeFirst(),
      )
    : undefined;
  if (!found) {
    await limit(db, `partner-wrong:${addressOf(request)}`, 60, 3600);
    throw new AppError("KEY_ENDED");
  }
  await limit(db, `partner:${found.id}`, REQUESTS_PER_HOUR, 3600);
  if (!found.rights.includes(right)) throw new AppError("NOT_ALLOWED");
  const state = stateOf(found);
  if (state !== "active" && (right === "listings.write" || state !== "restricted")) throw new AppError("RESTRICTED");
  if ((await db.transaction().execute((trx) => leads(trx, found.createdBy))) !== found.organisationId) {
    throw new AppError("OFFICE_RIGHT");
  }
  await asSystem(() =>
    db
      .updateTable("partnerKey")
      .set({ lastUsedAt: now, ...kept(token!) })
      .where("id", "=", found.id)
      .execute(),
  );
  return { id: found.id, personId: found.createdBy, officeId: found.organisationId };
}

/** The only way in for a key: as the person who made it, under the ordinary row rules. */
export async function asKey<T>(
  db: Db,
  request: FastifyRequest,
  right: KeyRight,
  work: (trx: Trx, key: Key) => Promise<T>,
): Promise<T> {
  const key = await useKey(db, request, right);
  return asAccount(db, key.personId, async (trx) => {
    const wanted = right === "leads.read" ? "chat" : "list";
    if ((await officeFor(trx, wanted)) !== key.officeId) throw new AppError("OFFICE_RIGHT");
    return work(trx, key);
  });
}

export function keys(app: FastifyInstance) {
  const { db } = app;

  app.get("/office/keys", async (request) => {
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => {
      const office = await leaderOf(trx, person);
      const items = await trx
        .selectFrom("partnerKey")
        .innerJoin("account", "account.id", "partnerKey.createdBy")
        .where("partnerKey.organisationId", "=", office)
        .select([
          "partnerKey.id",
          "partnerKey.name",
          "partnerKey.shown",
          "partnerKey.rights",
          "partnerKey.createdAt",
          "partnerKey.endsAt",
          "partnerKey.endedAt",
          "partnerKey.lastUsedAt",
          "account.displayName as madeBy",
        ])
        .orderBy("partnerKey.createdAt", "desc")
        .limit(50)
        .execute();
      return { items };
    });
  });

  // Not through `change`, which would keep the answer, and the answer holds the key.
  app.post("/office/keys", { config: { who: "active" } }, async (request, reply) => {
    const person = requireFresh(request);
    const body = z
      .strictObject({
        name: z.string().trim().min(1).max(60),
        rights: z.array(z.enum(RIGHTS)).min(1),
        days: z.int().min(1).max(365),
      })
      .parse(request.body);
    const key = `pk_${newToken()}`;
    const saved = await asAccount(db, person.id, async (trx) => {
      const office = await leaderOf(trx, person);
      return asSystem(async () => {
        const { n } = await trx
          .selectFrom("partnerKey")
          .where("organisationId", "=", office)
          .where("endedAt", "is", null)
          .where("endsAt", ">", now)
          .select(sql<number>`count(*)::int`.as("n"))
          .executeTakeFirstOrThrow();
        if (n >= KEYS_PER_OFFICE) {
          throw new AppError("BAD_REQUEST", {
            fields: { name: `An office has at most ${KEYS_PER_OFFICE} keys at once` },
            problems: { name: { code: "too_many", values: { most: KEYS_PER_OFFICE } } },
          });
        }
        const row = await trx
          .insertInto("partnerKey")
          .values({
            organisationId: office,
            name: body.name,
            ...kept(key),
            rights: [...new Set(body.rights)],
            createdBy: person.id,
            endsAt: sql<Date>`now() + make_interval(days => ${body.days})`,
          })
          .returning(["id", "name", "shown", "rights", "endsAt"])
          .executeTakeFirstOrThrow();
        await audit(trx, person.id, "office.key", { type: "organisation", id: office }, null, { key: row.id });
        return row;
      });
    });
    return reply.status(201).send({ ...saved, key });
  });

  app.delete("/office/keys/:id", { config: { who: "restricted" } }, async (request, reply) => {
    const person = requireFresh(request);
    const { id } = idParam.parse(request.params);
    await asAccount(db, person.id, async (trx) => {
      const office = await leaderOf(trx, person);
      const ended = await asSystem(() =>
        trx
          .updateTable("partnerKey")
          .set({ endedAt: now, endedBy: person.id })
          .where("id", "=", id)
          .where("organisationId", "=", office)
          .where("endedAt", "is", null)
          .returning("id")
          .executeTakeFirst(),
      );
      if (!ended) throw new AppError("NOT_FOUND");
      await audit(trx, person.id, "office.key_end", { type: "organisation", id: office }, null, { key: id });
    });
    return reply.status(204).send();
  });
}
