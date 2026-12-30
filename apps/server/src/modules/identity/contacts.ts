import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { asPerson, asSystem } from "../../acting.ts";
import { decrypt, encrypt, keyedHash, newToken, sha256 } from "../../crypto.ts";
import { asAccount, type Db, now, sql, type Trx } from "../../db.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { idParam, limit, requireFresh, signedIn } from "../../http.ts";
import { addressOf, countSms } from "../../limits.ts";
import { recordSecurity } from "../../security.ts";
import { settings } from "../../settings.ts";
import { deliverText } from "../../sms.ts";
import { noticeText } from "../../templates.ts";
import { CODE_MINUTES, mayText, newCode, secret, textCode, weigh } from "./codes.ts";
import { masked } from "./fresh.ts";
import { accountOf, contact, forget, ownContact, refuseBanned } from "./shared.ts";

/** How long the right code counts as proof, for the choice to close an empty account. */
const CHOICE_MINUTES = 15;

type Close = "other" | "this" | null;

const open = (trx: Trx) => trx.selectFrom("contactChange").where("stoppedAt", "is", null).where("doneAt", "is", null);

async function refuseSecond(trx: Trx, accountId: string, kind: string) {
  const waiting = await open(trx)
    .where("accountId", "=", accountId)
    .where("kind", "=", kind)
    .where("waitingUntil", "is not", null)
    .select("id")
    .executeTakeFirst();
  if (waiting) throw new AppError("WRONG_STEP");
}

const lock = (trx: Trx, accountId: string) =>
  trx.selectFrom("account").where("id", "=", accountId).select("id").forUpdate().execute();

/** Nothing in it that anyone would miss, and nothing that closing would let a person escape. */
async function isEmpty(trx: Trx, id: string): Promise<boolean> {
  // Reports and signals about the account are hidden from its owner.
  const { rows } = await asSystem(() =>
    sql`
    select 1 from account a where a.id = ${id} and a.status = 'active' and not is_held(a.id)
      and not exists (select 1 from account_role r where r.account_id = a.id and r.role <> 'member')
      and not exists (select 1 from organisation_member where account_id = a.id and left_at is null)
      and not exists (select 1 from offer where seller_id = a.id)
      and not exists (select 1 from authority where granted_by = a.id)
      and not exists (select 1 from verification where account_id = a.id)
      and not exists (select 1 from document where account_id = a.id)
      and not exists (select 1 from conversation where a.id in (buyer_id, seller_id))
      and not exists (select 1 from saved_property where account_id = a.id)
      and not exists (select 1 from saved_search where account_id = a.id)
      and not exists (select 1 from complaint where raised_by = a.id or (subject_id = a.id and resolved_at is null))
      and not exists (select 1 from fraud_signal where account_id = a.id and decided_at is null)
      and not exists (select 1 from locality_review where author_id = a.id)
      and not exists (select 1 from referral where account_id = a.id)
      and not exists (select 1 from campaign where account_id = a.id)
      and not exists (select 1 from business where account_id = a.id)
      and not exists (select 1 from fee_order where account_id = a.id)
      and not exists (select 1 from care_request where account_id = a.id)
      and not exists (select 1 from payment where account_id = a.id)`.execute(trx),
  );
  return rows.length > 0;
}

/** Inside asAccount of the account that goes. Its contacts become free; the encrypted copies stay as the law asks. */
async function closeEmpty(trx: Trx, request: FastifyRequest, id: string) {
  await lock(trx, id);
  if (!(await isEmpty(trx, id))) throw new AppError("WRONG_STEP");
  await asSystem(() =>
    trx
      .updateTable("account")
      .set({ status: "deleted", deletedAt: now, displayName: "Deleted user", phoneHash: null, emailHash: null })
      .where("id", "=", id)
      .execute(),
  );
  await trx.updateTable("session").set({ revokedAt: now }).where("accountId", "=", id).execute();
  await trx.deleteFrom("nominee").where("accountId", "=", id).execute();
  await recordSecurity(trx, request, "account_deleted", id, { by: "empty_account" });
}

/** Starts the wait, and gathers what is needed to tell the contacts the account has now. */
async function startWaiting(trx: Trx, accountId: string, id: string) {
  const token = newToken();
  const { waitingUntil } = await trx
    .updateTable("contactChange")
    .set({
      confirmedAt: now,
      waitingUntil: sql<Date>`now() + make_interval(hours => ${settings.contactStopHours})`,
      stopHash: sha256(token),
    })
    .where("id", "=", id)
    .returning("waitingUntil")
    .executeTakeFirstOrThrow();
  await trx
    .insertInto("notification")
    .values({
      accountId,
      topic: "security",
      template: "contact_changing",
      channel: "site",
      dedupeKey: `${id}:changing`,
      data: JSON.stringify({ changeId: id }),
      sentAt: now,
    })
    .execute();
  const { language, noticeLanguage } = await trx
    .selectFrom("account")
    .where("id", "=", accountId)
    .select(["language", "noticeLanguage"])
    .executeTakeFirstOrThrow();
  return { id, waitingUntil: waitingUntil!, token, language: noticeLanguage ?? language, old: await ownContact(trx) };
}

/** Sent here and not as a notice, because only this message carries the link that stops the change. */
export async function tellOld(
  db: Db,
  { token, language, old }: { token: string; language: string; old: Record<"phone" | "email", string | null> },
): Promise<boolean> {
  const text = `${noticeText("contact_changing", language)} ${env.SITE_URL}/${language}/stop-change/${token}`;
  let told = false;
  for (const to of [old.phone, old.email]) {
    if (!to || (to === old.phone && !(await countSms(db, "notice")))) continue;
    told = (await deliverText(to, text, "contact_changing", language)) === "sent" || told;
  }
  return told;
}

/** The hours to stop a change count from the message that left. */
export const markTold = (trx: Trx, id: string) =>
  trx
    .updateTable("contactChange")
    .set({ toldAt: now, waitingUntil: sql<Date>`now() + make_interval(hours => ${settings.contactStopHours})` })
    .where("id", "=", id)
    .returning("waitingUntil")
    .executeTakeFirstOrThrow();

export function contacts(app: FastifyInstance) {
  const { db } = app;

  async function tell(request: FastifyRequest, personId: string, started: Awaited<ReturnType<typeof startWaiting>>) {
    const { id } = started;
    if (await tellOld(db, started)) {
      return (await asAccount(db, personId, (trx) => markTold(trx, id))).waitingUntil!;
    }
    // Nobody could stop a change that nobody heard of.
    request.log.error("the old contact was not told of a change");
    await asAccount(db, personId, (trx) =>
      trx.updateTable("contactChange").set({ stoppedAt: now }).where("id", "=", id).execute(),
    );
    throw new AppError("NOT_SENT");
  }

  app.post("/me/contacts", { config: { who: "restricted" } }, async (request, reply) => {
    const person = requireFresh(request);
    const { contact: next } = z.object({ contact }).parse(request.body);
    const { kind, value: to } = next;
    await asAccount(db, person.id, async (trx) => {
      if ((await ownContact(trx))[kind] === to) {
        throw new AppError("BAD_REQUEST", {
          fields: { contact: "This is already your contact" },
          problems: { contact: { code: "nothing_changed" } },
        });
      }
      await refuseSecond(trx, person.id, kind);
    });
    await limit(db, `contact:${person.id}`, settings.codes.perRequester, 3600);
    // Whether another account has it never changes the answer here.
    await weigh(db, request, to, async () => !(await db.transaction().execute((trx) => accountOf(trx, to))));
    await mayText(db, request, next);
    const code = newCode();
    const { id } = await asAccount(db, person.id, async (trx) => {
      await trx
        .updateTable("contactChange")
        .set({ stoppedAt: now })
        .where("accountId", "=", person.id)
        .where("kind", "=", kind)
        .where("waitingUntil", "is", null)
        .where("stoppedAt", "is", null)
        .where("doneAt", "is", null)
        .execute();
      return trx
        .insertInto("contactChange")
        .values({
          accountId: person.id,
          kind,
          newHash: keyedHash(to),
          newEncrypted: encrypt(to),
          codeHash: secret("contact", `${person.id}:${to}`, code),
          codeEndsAt: sql<Date>`now() + make_interval(mins => ${CODE_MINUTES})`,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
    });
    await textCode(request, to, code);
    return reply.status(202).send({ id, sentTo: masked(next) });
  });

  app.post("/me/contacts/changes/:id", { config: { who: "restricted" } }, async (request) => {
    const person = signedIn(request);
    const { id } = idParam.parse(request.params);
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(request.body);
    // A transaction of its own, so a wrong try is never forgotten.
    const attempt = await asAccount(db, person.id, (trx) =>
      trx
        .updateTable("contactChange")
        .set((eb) => ({ attempts: eb("attempts", "+", 1) }))
        .where("id", "=", id)
        .where("accountId", "=", person.id)
        .where("confirmedAt", "is", null)
        .where("stoppedAt", "is", null)
        .where("codeEndsAt", ">", now)
        .where("attempts", "<", 5)
        .returning(["kind", "codeHash", "newEncrypted"])
        .executeTakeFirst(),
    );
    const to = attempt && decrypt(attempt.newEncrypted);
    if (!attempt || !secret("contact", `${person.id}:${to}`, code).equals(attempt.codeHash)) {
      await recordSecurity(db, request, "code_wrong", person.id, { by: "new_contact" });
      throw new AppError("CODE_WRONG");
    }

    const result = await asAccount(db, person.id, async (trx) => {
      await lock(trx, person.id);
      await refuseSecond(trx, person.id, attempt.kind);
      const holder = await accountOf(trx, to!);
      if (!holder) await refuseBanned(trx, to!);
      if (!holder || holder === person.id) return { started: await startWaiting(trx, person.id, id) };
      await trx.updateTable("contactChange").set({ confirmedAt: now }).where("id", "=", id).execute();
      return { holder };
    });

    if ("holder" in result) {
      const holder = result.holder!;
      let close: Close = null;
      if (await asAccount(db, holder, (trx) => isEmpty(trx, holder))) close = "other";
      else if (await asAccount(db, person.id, (trx) => isEmpty(trx, person.id))) close = "this";
      throw new AppError("CONTACT_USED", { extra: { changeId: id, close } });
    }
    return { id, waitingUntil: await tell(request, person.id, result.started) };
  });

  /** After CONTACT_USED: closes the empty one of the two accounts, the one the person was told about. */
  app.post("/me/contacts/changes/:id/close-empty", { config: { who: "restricted" } }, async (request, reply) => {
    const person = requireFresh(request);
    const { id } = idParam.parse(request.params);
    const { close } = z.object({ close: z.enum(["other", "this"]) }).parse(request.body);
    const proven = await asAccount(db, person.id, (trx) =>
      open(trx)
        .where("id", "=", id)
        .where("accountId", "=", person.id)
        .where("waitingUntil", "is", null)
        .where("confirmedAt", ">", sql<Date>`now() - make_interval(mins => ${CHOICE_MINUTES})`)
        .select(["kind", "newEncrypted"])
        .executeTakeFirst(),
    );
    if (!proven) throw new AppError("WRONG_STEP");
    const holder = await db.transaction().execute((trx) => accountOf(trx, decrypt(proven.newEncrypted)));
    if (!holder || holder === person.id) throw new AppError("WRONG_STEP");

    if (close === "this") {
      await asAccount(db, person.id, async (trx) => {
        await trx.updateTable("contactChange").set({ stoppedAt: now }).where("id", "=", id).execute();
        await closeEmpty(trx, request, person.id);
      });
      forget(reply);
      return { closed: close };
    }
    // In one transaction, so that no account is closed for a change that then does not begin.
    const started = await asAccount(db, person.id, async (trx) => {
      await lock(trx, person.id);
      const still = await open(trx)
        .where("id", "=", id)
        .where("waitingUntil", "is", null)
        .select("id")
        .forUpdate()
        .executeTakeFirst();
      if (!still) throw new AppError("WRONG_STEP");
      await refuseSecond(trx, person.id, proven.kind);
      await asPerson(holder, () => closeEmpty(trx, request, holder));
      return startWaiting(trx, person.id, id);
    });
    return { closed: close, id, waitingUntil: await tell(request, person.id, started) };
  });

  app.delete("/me/contacts/changes/:id", { config: { who: "leaving" } }, async (request, reply) => {
    const person = signedIn(request);
    const { id } = idParam.parse(request.params);
    await asAccount(db, person.id, async (trx) => {
      const stopped = await trx
        .updateTable("contactChange")
        .set({ stoppedAt: now })
        .where("id", "=", id)
        .where("accountId", "=", person.id)
        .where("stoppedAt", "is", null)
        .where("doneAt", "is", null)
        .returning("id")
        .executeTakeFirst();
      if (!stopped) throw new AppError("NOT_FOUND");
    });
    return reply.status(204).send();
  });

  /** By the link in the message, without a session. Whoever asked for the change is signed out too. */
  app.post("/contact-changes/stop", { config: { who: "anyone" } }, async (request, reply) => {
    const { token } = z.object({ token: z.string().min(20).max(100) }).parse(request.body);
    await limit(db, `stop:from:${addressOf(request)}`, 30, 3600);
    await db.transaction().execute(async (trx) => {
      const { rows } = await sql<{ id: string | null }>`select stop_contact_change(${sha256(token)}) as id`.execute(
        trx,
      );
      const accountId = rows[0]?.id;
      if (!accountId) throw new AppError("NOT_FOUND");
      await asSystem(() =>
        trx.updateTable("session").set({ revokedAt: now }).where("accountId", "=", accountId).execute(),
      );
    });
    return reply.status(204).send();
  });
}
