import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { keyedHash, keyedHashes } from "../../crypto.ts";
import { asAccount, lock, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, limit, signedIn } from "../../http.ts";
import { notify } from "../../notify.ts";
import { worksInOffice } from "../../office.ts";
import { settings } from "../../settings.ts";
import { canReach, sendText } from "../../sms.ts";
import { accountOf, contact, ownContact } from "../identity.ts";
import { refuseStaff } from "./office.ts";
import { membersOf, needLeader, placeOf, rights } from "./shared.ts";

const full = () =>
  new AppError("BAD_REQUEST", {
    fields: { contact: `An office has at most ${settings.office.members} people` },
    problems: { contact: { code: "too_many", values: { most: settings.office.members } } },
  });

/** The name is free text, so only its letters go to a stranger's phone. */
const spoken = (name: string) =>
  name
    .replace(/[^\p{L}\p{M}\p{N} ]/gu, "")
    .trim()
    .slice(0, 40);

export function inviteText(office: string, email: boolean, hindi: boolean) {
  return hindi
    ? `दफ़्तर ${office} आपको अपनी टीम में बुला रहा है। जवाब देने के लिए इस ${email ? "ईमेल" : "नंबर"} से साइन इन करें।`
    : `The office ${office} invites you to its team. Sign in with this ${email ? "email address" : "number"} to answer.`;
}

async function ownHashes(trx: Trx) {
  const own = await ownContact(trx);
  return [own.phone, own.email].flatMap((value) => (value ? keyedHashes(value) : []));
}

/**
 * Open invitations to these contacts. The office itself is hidden from others by its row rules. One counts only
 * while the person who sent it could still send it, and not for somebody who left the office after it was made.
 */
const openInvites = (trx: Trx, hashes: Buffer[], personId: string) =>
  trx
    .selectFrom("organisationInvite as invite")
    .innerJoin("organisation", "organisation.id", "invite.organisationId")
    .innerJoin("account", "account.id", "invite.invitedBy")
    .where("invite.contactHash", "in", hashes)
    .where("invite.answeredAt", "is", null)
    .where("invite.endsAt", ">", now)
    .where("organisation.closedAt", "is", null)
    .where(
      sql<boolean>`exists (select 1 from organisation_member m where m.organisation_id = invite.organisation_id
        and m.account_id = invite.invited_by and m.left_at is null
        and m.role in ('owner', case when invite.role = 'member' then 'manager' end))`,
    )
    .where(
      sql<boolean>`not exists (select 1 from organisation_member m where m.organisation_id = invite.organisation_id
        and m.account_id = ${personId} and m.left_at >= invite.created_at)`,
    )
    .select([
      "invite.id",
      "invite.role",
      "invite.mayList",
      "invite.mayChat",
      "invite.mayNumbers",
      "invite.endsAt",
      "organisation.name as office",
      "organisation.kind",
      "account.displayName as invitedBy",
    ])
    .orderBy("invite.createdAt");

export function invites(app: FastifyInstance) {
  const { db } = app;

  app.post("/office/invites", { config: { who: "active" } }, async (request, reply) => {
    const body = rights
      .partial()
      .extend({ contact, role: z.enum(["manager", "member"]).default("member") })
      .parse(request.body);
    const { value } = body.contact;
    // A repeated request gets the first answer and sends nothing again.
    let made = false;
    const { saved, text } = await change(request, async (trx, person) => {
      const place = await placeOf(trx, person);
      needLeader(place);
      if (place.role !== "owner" && body.role !== "member") throw new AppError("OFFICE_RIGHT");
      await limit(trx, `office-invites:${place.id}`, settings.office.invitesPerDay, 86_400);
      return asSystem(async () => {
        const all = await membersOf(trx, place.id).execute();
        const known = await accountOf(trx, value);
        if (all.some((member) => member.id === known)) throw new AppError("IN_OFFICE");
        if (all.length >= settings.office.members) throw full();
        // A new invitation takes the place of an open one to the same person.
        await trx
          .deleteFrom("organisationInvite")
          .where("organisationId", "=", place.id)
          .where("contactHash", "in", keyedHashes(value))
          .where("answeredAt", "is", null)
          .execute();
        const saved = await trx
          .insertInto("organisationInvite")
          .values({
            organisationId: place.id,
            contactHash: keyedHash(value),
            role: body.role,
            mayList: body.mayList ?? true,
            mayChat: body.mayChat ?? true,
            mayNumbers: body.mayNumbers ?? false,
            invitedBy: person.id,
            endsAt: sql<Date>`now() + make_interval(days => ${settings.office.inviteDays})`,
          })
          .returning(["id", "role", "createdAt", "endsAt"])
          .executeTakeFirstOrThrow();
        if (known) await notify(trx, known, "offers", "office_invited", `invite:${saved.id}`);
        await audit(trx, person.id, "office.invite", { type: "organisation", id: place.id }, null, {
          invite: saved.id,
          role: body.role,
        });
        made = true;
        const text = inviteText(spoken(place.name), value.includes("@"), person.language === "hi");
        // Whether the contact has an account stays unknown to the office, so both get the same answer.
        return { saved, text: { text, language: person.language === "hi" ? "hi" : "en" } };
      });
    });
    if (made && canReach(value)) {
      sendText(value, text.text, "office_invited", text.language).catch((error) =>
        request.log.error({ err: error }, "invited person not told"),
      );
    }
    return reply.status(201).send(saved);
  });

  app.delete("/office/invites/:id", { config: { who: "active" } }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await change(request, async (trx, person) => {
      const place = await placeOf(trx, person);
      needLeader(place);
      const gone = await asSystem(() =>
        trx
          .deleteFrom("organisationInvite")
          .where("id", "=", id)
          .where("organisationId", "=", place.id)
          .where("answeredAt", "is", null)
          .returning("id")
          .executeTakeFirst(),
      );
      if (!gone) throw new AppError("NOT_FOUND");
    });
    return reply.status(204).send();
  });

  app.get("/me/office-invites", async (request) => {
    const person = signedIn(request);
    const items = await asAccount(db, person.id, async (trx) => {
      const hashes = await ownHashes(trx);
      return hashes.length ? asSystem(() => openInvites(trx, hashes, person.id).execute()) : [];
    });
    return { items };
  });

  app.post("/me/office-invites/:id", { config: { who: "active" } }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { answer } = z.strictObject({ answer: z.enum(["yes", "no"]) }).parse(request.body);
    await change(request, async (trx, person) => {
      const hashes = await ownHashes(trx);
      const found = hashes.length
        ? await asSystem(() =>
            openInvites(trx, hashes, person.id)
              .where("invite.id", "=", id)
              .select(["invite.organisationId", "invite.invitedBy as inviter"])
              .executeTakeFirst(),
          )
        : undefined;
      if (!found) throw new AppError("NOT_FOUND");
      if (answer === "yes") await refuseStaff(trx, person);
      await asSystem(async () => {
        await lock(trx, `office|${found.organisationId}`);
        const answered = await trx
          .updateTable("organisationInvite")
          .set({ answeredAt: now, acceptedBy: answer === "yes" ? person.id : null })
          .where("id", "=", id)
          .where("answeredAt", "is", null)
          .returning("id")
          .executeTakeFirst();
        if (!answered) throw new AppError("NOT_FOUND");
        if (answer === "no") return;
        if (await worksInOffice(trx, person.id)) throw new AppError("IN_OFFICE");
        if ((await membersOf(trx, found.organisationId).execute()).length >= settings.office.members) throw full();
        const place = {
          role: found.role,
          mayList: found.mayList,
          mayChat: found.mayChat,
          mayNumbers: found.mayNumbers,
          addedBy: found.inviter,
          joinedAt: now,
          leftAt: null,
        };
        // Somebody who comes back has a row from the first time.
        await trx
          .insertInto("organisationMember")
          .values({ organisationId: found.organisationId, accountId: person.id, ...place })
          .onConflict((conflict) => conflict.columns(["organisationId", "accountId"]).doUpdateSet(place))
          .execute();
        await audit(trx, person.id, "office.join", { type: "organisation", id: found.organisationId }, null);
        await notify(trx, found.inviter, "offers", "office_joined", `joined:${id}`);
      });
    });
    return reply.status(204).send();
  });
}
