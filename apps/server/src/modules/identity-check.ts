import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../acting.ts";
import { audit } from "../audit.ts";
import { asAccount, type Db, now, sql, type Trx } from "../db.ts";
import { env } from "../env.ts";
import { AppError } from "../errors.ts";
import { change, languageOf, signedIn } from "../http.ts";
import {
  answerShape,
  ask,
  CONSENT,
  type IdentitySupplier,
  levelOf,
  limits,
  type SupplierAnswer,
  sampleThis,
  startedShape,
  supplier,
} from "../identity-supplier.ts";
import { addressOf, limit } from "../limits.ts";
import { notify } from "../notify.ts";
import { evaluateSeller } from "../publishing.ts";
import { settings } from "../settings.ts";

/** What is known here about an account that asks for two reviewers. */
async function risksOf(trx: Trx, accountId: string): Promise<string[]> {
  const { rows } = await asSystem(() =>
    sql<{ refused: boolean; complained: boolean }>`select
      exists (select 1 from verification where account_id = ${accountId} and kind = 'identity' and result = 'failed'
        and checked_at > now() - make_interval(days => ${limits.refusalDays}::int)) as refused,
      exists (select 1 from complaint where resolved_at is null and (
        (subject_type = 'account' and subject_id = ${accountId})
        or (subject_type = 'offer' and subject_id in (select id from offer where seller_id = ${accountId})))
      ) as complained`.execute(trx),
  );
  return [...(rows[0]!.refused ? ["recent_refusal"] : []), ...(rows[0]!.complained ? ["complaint"] : [])];
}

interface Waiting {
  level: string | null;
  note: string | null;
  supplierReference: string | null;
}

/**
 * What a card sent to a reviewer takes over from the case it follows, so that sending a card does not
 * get round a second look.
 */
export async function cardCase(trx: Trx, accountId: string, before: Waiting | undefined) {
  if (before?.level) {
    const { level, note, supplierReference } = before;
    return { level: level as "unclear" | "risky", note, supplierReference };
  }
  const risks = supplier() ? await risksOf(trx, accountId) : [];
  return risks.length ? { level: "risky" as const, note: risks.join(",") } : {};
}

interface Case {
  id: string;
  accountId: string;
  supplierReference: string | null;
}

async function record(trx: Trx, row: Case, by: IdentitySupplier, answer: SupplierAnswer) {
  const open = await trx
    .selectFrom("verification")
    .where("id", "=", row.id)
    .where("result", "=", "pending")
    .where("level", "is", null)
    .where("supplierReference", "=", row.supplierReference)
    .select("id")
    .forUpdate()
    .executeTakeFirst();
  // The supplier said it twice, or the person sent a card meanwhile.
  if (!open) return;
  const account = await trx
    .selectFrom("account")
    .where("id", "=", row.accountId)
    .select("displayName")
    .executeTakeFirstOrThrow();
  const risks = await risksOf(trx, row.accountId);
  const shared = await trx
    .selectFrom("verification")
    .where("kind", "=", "identity")
    .where("supplierReference", "=", answer.reference)
    .where("level", "is not", null)
    .where("accountId", "!=", row.accountId)
    .select("id")
    .limit(1)
    .executeTakeFirst();
  if (shared) risks.push("shared_reference");
  const { level, why } = levelOf(answer, account.displayName, risks);
  const clear = level === "clear";
  await trx
    .updateTable("verification")
    .set({
      level,
      supplierReference: answer.reference,
      note: why.join(",") || null,
      ...(clear && {
        result: "passed",
        checkedAt: now,
        expiresAt: sql<Date>`now() + make_interval(months => ${settings.checkMonths.identity}::int)`,
        sampled: sampleThis(),
      }),
    })
    .where("id", "=", row.id)
    .execute();
  await audit(
    trx,
    null,
    clear ? "verification.passed" : "verification.to_people",
    { type: "account", id: row.accountId },
    why.join(",") || null,
    { kind: "identity", provider: by.name, level },
  );
  if (!clear) return;
  await notify(trx, row.accountId, "offers", "verification_passed", `verification:${row.id}`, { kind: "identity" });
  await evaluateSeller(trx, row.accountId);
}

/** False when the supplier gave no usable answer. */
async function settle(db: Db, by: IdentitySupplier, row: Case): Promise<boolean> {
  const answer = await ask(answerShape, (signal) => by.status(row.supplierReference!, signal));
  if (!answer) return false;
  if (answer.state === "done") {
    await asSystem(() => db.transaction().execute((trx) => record(trx, row, by, answer)));
  }
  return true;
}

/** Cases at the supplier that have no answer yet. */
const atSupplier = (db: Db, by: IdentitySupplier) =>
  db
    .selectFrom("verification")
    .where("kind", "=", "identity")
    .where("provider", "=", by.name)
    .where("result", "=", "pending")
    .where("level", "is", null)
    .where("supplierReference", "is not", null)
    .select(["id", "accountId", "supplierReference"]);

/** For answers whose message never arrived. */
export async function askWaiting(db: Db): Promise<void> {
  const by = supplier();
  if (!by) return;
  const rows = await asSystem(() =>
    atSupplier(db, by)
      .where(sql<boolean>`created_at between now() - make_interval(hours => ${limits.askHours}::int)
        and now() - interval '2 minutes'`)
      .orderBy("createdAt")
      .limit(50)
      .execute(),
  );
  for (const row of rows) await settle(db, by, row);
}

async function stateOf(db: Db, accountId: string) {
  const row = await db
    .selectFrom("verification")
    .where("accountId", "=", accountId)
    .where("kind", "=", "identity")
    .where("result", "=", "pending")
    .select(["level", "supplierReference", "documentId"])
    .executeTakeFirst();
  if (!row?.supplierReference || row.documentId) return "none" as const;
  return row.level ? ("card_needed" as const) : ("waiting" as const);
}

export function identityCheck(app: FastifyInstance) {
  const { db } = app;

  app.get("/me/identity-check", async (request) => {
    const person = signedIn(request);
    const language = languageOf(request) === "hi" ? "hi" : "en";
    return {
      open: !!supplier(),
      state: await stateOf(db, person.id),
      consent: { version: CONSENT.version, text: CONSENT[language] },
    };
  });

  app.post("/me/identity-check", { config: { who: "active" } }, async (request) => {
    const person = signedIn(request);
    const by = supplier();
    if (!by) throw new AppError("SWITCHED_OFF");
    const body = z.object({ consent: z.literal(true), consentVersion: z.literal(CONSENT.version) }).parse(request.body);
    const taken = await db
      .selectFrom("verification")
      .where("accountId", "=", person.id)
      .where("kind", "=", "identity")
      // A case for people stays with people, and a pass with time left needs no new one.
      .where(
        sql<boolean>`((result = 'pending' and level is not null)
          or (result = 'passed' and revoked_at is null and expires_at > now() + make_interval(days => ${settings.checkReminderDays}::int)))`,
      )
      .select("id")
      .limit(1)
      .executeTakeFirst();
    if (taken) throw new AppError("WRONG_STEP");
    await limit(db, `identity-check:${person.id}`, limits.startsPerDay, 86_400);
    const language = languageOf(request) === "hi" ? "hi" : "en";
    await asAccount(db, person.id, (trx) =>
      trx
        .insertInto("consent")
        .values({
          accountId: person.id,
          purpose: "identity_check",
          noticeVersion: body.consentVersion,
          language,
          given: true,
        })
        .execute(),
    );
    // Not tried twice: each start can be charged.
    const started = await ask(
      startedShape,
      (signal) =>
        by.start(
          {
            returnTo: `${env.SITE_URL}/${language}/account/settings#identity`,
            language,
            consentVersion: body.consentVersion,
          },
          signal,
        ),
      1,
    );
    if (!started) return { state: "none", url: null, unavailable: true };
    await change(request, async (trx) => {
      await trx
        .updateTable("verification")
        .set({ result: "expired", note: "replaced", checkedAt: now })
        .where("accountId", "=", person.id)
        .where("kind", "=", "identity")
        .where("result", "=", "pending")
        .where("level", "is", null)
        .execute();
      await trx
        .insertInto("verification")
        .values({ accountId: person.id, kind: "identity", provider: by.name, supplierReference: started.reference })
        .execute();
    });
    return { state: "waiting", url: started.url, unavailable: false };
  });

  app.post("/me/identity-check/refresh", { config: { who: "active" } }, async (request) => {
    const person = signedIn(request);
    const by = supplier();
    let reached = !!by;
    if (by) {
      await limit(db, `identity-refresh:${person.id}`, 30, 3600);
      const row = await atSupplier(db, by).where("accountId", "=", person.id).executeTakeFirst();
      if (row) reached = await settle(db, by, row);
    }
    return { state: await stateOf(db, person.id), reached };
  });

  // The message only says that there is news. The answer itself is asked for, so a forged one decides nothing.
  app.post("/identity-supplier/callback", { config: { who: "anyone" } }, async (request, reply) => {
    const by = supplier();
    if (!by) throw new AppError("SWITCHED_OFF");
    await limit(db, `identity-callback:${addressOf(request)}`, 120, 60);
    const session = by.callback(request.headers, request.body);
    if (session) {
      const row = await asSystem(() => atSupplier(db, by).where("supplierReference", "=", session).executeTakeFirst());
      if (row) await settle(db, by, row);
    }
    return reply.status(204).send();
  });
}
