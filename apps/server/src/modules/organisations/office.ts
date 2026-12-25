import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem, bySystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, type Person, signedIn } from "../../http.ts";
import { worksInOffice } from "../../office.ts";
import { settings } from "../../settings.ts";
import { needIdentity } from "../conversations.ts";
import { checkName } from "../identity.ts";
import { handOver } from "./hand-over.ts";
import { membersOf, needLeader, type Place, placeOf } from "./shared.ts";

const officeName = z.string().trim().min(2).max(120);

/** Staff decide about offices and their listings, so nobody is both. */
export const refuseStaff = bySystem(async (trx: Trx, person: Person) => {
  const role = await trx
    .selectFrom("accountRole")
    .where("accountId", "=", person.id)
    .where("role", "in", ["reviewer", "support", "admin"])
    .select("role")
    .limit(1)
    .executeTakeFirst();
  if (role) throw new AppError("NOT_ALLOWED");
});

const shown = bySystem(async (trx: Trx, place: Place, person: Person) => {
  const leader = place.role !== "member";
  const members = await membersOf(trx, place.id)
    .select([
      sql<number>`(select count(*)::int from offer o where o.organisation_id = ${place.id} and o.seller_id = account.id and o.status in ('draft', 'checking', 'live', 'paused'))`.as(
        "offers",
      ),
      sql<boolean>`exists (select 1 from verification v where v.account_id = account.id and v.kind = 'identity'
        and v.result = 'passed' and v.revoked_at is null and coalesce(v.expires_at > now(), true))`.as("checked"),
    ])
    .execute();
  const invites = await trx
    .selectFrom("organisationInvite")
    .innerJoin("account", "account.id", "organisationInvite.invitedBy")
    .where("organisationInvite.organisationId", "=", place.id)
    .where("organisationInvite.answeredAt", "is", null)
    .where("organisationInvite.endsAt", ">", now)
    .select([
      "organisationInvite.id",
      "organisationInvite.role",
      "organisationInvite.createdAt",
      "organisationInvite.endsAt",
      "account.displayName as invitedBy",
    ])
    .orderBy("organisationInvite.createdAt")
    .execute();
  const registrations = await trx
    .selectFrom("verification")
    .where("organisationId", "=", place.id)
    .where("revokedAt", "is", null)
    .select(["id", "kind", "reference", "result", "note", "expiresAt", "createdAt"])
    .orderBy("createdAt", "desc")
    .limit(20)
    .execute();
  const { rows } = await sql<{ name: string | null }>`select office_name(${place.id}::uuid) as name`.execute(trx);
  const { id, name, kind, createdAt, ...mine } = place;
  return {
    office: { id, name, kind, createdAt, nameIsPublic: rows[0]!.name !== null },
    me: { id: person.id, ...mine },
    members: members.map(({ offers, ...member }) => ({ ...member, ...(leader && { offers }) })),
    invites: leader ? invites : [],
    registrations,
    limits: settings.office,
  };
});

export function office(app: FastifyInstance) {
  const { db } = app;

  /** Null for a person who works in no office. */
  app.get("/office", async (request) => {
    const person = signedIn(request);
    return db.transaction().execute(async (trx) => {
      if (!(await worksInOffice(trx, person.id))) return { office: null };
      return shown(trx, await placeOf(trx, person, false), person);
    });
  });

  app.post("/office", { config: { who: "active" } }, async (request, reply) => {
    const body = z
      .strictObject({ name: officeName, kind: z.enum(["broker", "builder", "company"]) })
      .parse(request.body);
    checkName("name", body.name);
    const saved = await change(request, async (trx, person) => {
      await refuseStaff(trx, person);
      await needIdentity(trx, person.id);
      return asSystem(async () => {
        if (await worksInOffice(trx, person.id)) throw new AppError("IN_OFFICE");
        const { id } = await trx
          .insertInto("organisation")
          .values({ ...body, createdBy: person.id })
          .returning("id")
          .executeTakeFirstOrThrow();
        await trx
          .insertInto("organisationMember")
          .values({ organisationId: id, accountId: person.id, role: "owner", mayNumbers: true })
          .execute();
        await audit(trx, person.id, "office.open", { type: "organisation", id }, null);
        return shown(trx, await placeOf(trx, person, false), person);
      });
    });
    return reply.status(201).send(saved);
  });

  app.patch("/office", { config: { who: "active" } }, async (request) => {
    const { name } = z.strictObject({ name: officeName }).parse(request.body);
    checkName("name", name);
    return change(request, async (trx, person) => {
      const place = await placeOf(trx, person);
      if (place.role !== "owner") throw new AppError("OFFICE_RIGHT");
      return asSystem(async () => {
        // A reviewer compares the name with the registration, so it stays as it was then.
        const seen = await trx
          .selectFrom("verification")
          .where("organisationId", "=", place.id)
          .where("result", "in", ["pending", "passed"])
          .where("revokedAt", "is", null)
          .select("id")
          .limit(1)
          .executeTakeFirst();
        if (seen) throw new AppError("WRONG_STEP");
        await trx.updateTable("organisation").set({ name }).where("id", "=", place.id).execute();
        return shown(trx, { ...place, name }, person);
      });
    });
  });

  /** A listing with its chats goes to a colleague. */
  app.post("/offers/:id/hand-over", { config: { who: "active" } }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { to } = z.strictObject({ to: z.uuid() }).parse(request.body);
    await change(request, async (trx, person) => {
      const place = await placeOf(trx, person);
      await asSystem(async () => {
        const offer = await trx
          .selectFrom("offer")
          .where("id", "=", id)
          .where("organisationId", "=", place.id)
          .select("sellerId")
          .executeTakeFirst();
        if (!offer) throw new AppError("NOT_FOUND");
        if (offer.sellerId !== person.id) needLeader(place);
        const next = (await membersOf(trx, place.id).execute()).find((member) => member.id === to);
        if (!next || to === offer.sellerId || (next.role === "member" && !(next.mayList && next.mayChat))) {
          throw new AppError("BAD_REQUEST", {
            fields: { to: "Choose a colleague who may handle listings and chats" },
            problems: { to: { code: "wrong_choice" } },
          });
        }
        await needIdentity(trx, to);
        await handOver(trx, place.id, offer.sellerId, to, person.id, id);
      });
    });
    return reply.status(204).send();
  });
}
