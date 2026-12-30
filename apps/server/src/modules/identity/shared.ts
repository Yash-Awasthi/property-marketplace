import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { bySystem } from "../../acting.ts";
import { decrypt, keyedHashes, newToken, sha256 } from "../../crypto.ts";
import { type Db, sql, type Trx } from "../../db.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { SESSION_COOKIE } from "../../http.ts";
import { notify } from "../../notify.ts";
import { recordSecurity } from "../../security.ts";
import { NOTICE_VERSION } from "../../settings.ts";
import { codesByWhatsApp } from "../../sms.ts";

export const contact = z
  .string()
  .trim()
  .transform((value, ctx) => {
    if (value.includes("@")) {
      const email = z.email().safeParse(value.toLowerCase());
      if (email.success) return { kind: "email" as const, value: email.data };
    } else {
      const digits = value.replace(/[\s()-]/g, "").replace(/^(\+91|0091|91(?=\d{10}$)|0)/, "");
      if (/^[6-9]\d{9}$/.test(digits)) return { kind: "phone" as const, value: `+91${digits}` };
      // An owner who lives abroad. Only WhatsApp reaches such a number.
      const foreign = value.replace(/[\s()-]/g, "").replace(/^00/, "+");
      if (codesByWhatsApp && /^\+(?!91)[1-9]\d{6,14}$/.test(foreign)) return { kind: "phone" as const, value: foreign };
    }
    ctx.addIssue({ code: "custom", message: "Enter a 10-digit Indian mobile number or an email address" });
    return z.NEVER;
  });

export const language = z.enum(["hi", "en"]);
const DAY = 86_400;
const KNOWN = env.NODE_ENV === "production" ? "__Host-known" : "known_browser";
const cookie = { path: "/", sameSite: "lax", secure: env.NODE_ENV === "production" } as const;

/** The account that signs in with this contact, also when it was saved with an earlier key. */
export async function accountOf(trx: Trx, value: string): Promise<string | null> {
  const { rows } = await sql<{
    id: string | null;
  }>`select account_by_contact(${keyedHashes(value)}::bytea[]) as id`.execute(trx);
  return rows[0]?.id ?? null;
}

/** Refuses a contact of a banned person who deleted the account. Ask only after its code was right. */
export async function refuseBanned(trx: Trx, value: string): Promise<void> {
  const { rows } = await sql<{
    banned: boolean;
  }>`select contact_banned(${keyedHashes(value)}::bytea[]) as banned`.execute(trx);
  if (rows[0]!.banned) throw new AppError("ACCOUNT_CLOSED");
}

/** Only inside asAccount: the signed-in person's own phone and email. */
export async function ownContact(trx: Trx) {
  const { rows } = await sql<{ phone: Buffer | null; email: Buffer | null }>`select * from own_contact()`.execute(trx);
  return {
    phone: rows[0]?.phone ? decrypt(rows[0].phone) : null,
    email: rows[0]?.email ? decrypt(rows[0].email) : null,
  };
}

/** Every form their own phone and email may be stored in. */
export async function ownHashes(trx: Trx) {
  const own = await ownContact(trx);
  return [own.phone, own.email].flatMap((value) => (value ? keyedHashes(value) : []));
}

/** A person is asked again when the privacy notice has a new version. */
export const noticeNeeded = bySystem(lacksNotice);
async function lacksNotice(db: Db, accountId: string): Promise<boolean> {
  const last = await db
    .selectFrom("consent")
    .where("accountId", "=", accountId)
    .where("purpose", "=", "service")
    .select(["noticeVersion", "given"])
    .orderBy("recordedAt", "desc")
    .limit(1)
    .executeTakeFirst();
  return !last?.given || last.noticeVersion !== NOTICE_VERSION;
}

const marksIn = (request: FastifyRequest) => (request.cookies[KNOWN] ?? "").split(".").filter(Boolean);
/** The first is made with the key of today. A change of contact raises the epoch, which ends the earlier marks. */
const marksOf = (accountId: string, epoch: number) =>
  keyedHashes(epoch ? `known:${accountId}:${epoch}` : `known:${accountId}`).map((hash) => hash.toString("base64url"));

/** Marks this browser as known to the account. Without the mark a sign-in is announced as a new device. */
function rememberBrowser(request: FastifyRequest, reply: FastifyReply, accountId: string, epoch: number): boolean {
  const marks = marksIn(request);
  const mine = marksOf(accountId, epoch);
  const others = marks.filter((mark) => !mine.includes(mark));
  reply.setCookie(KNOWN, [mine[0], ...others].slice(0, 5).join("."), { ...cookie, httpOnly: true, maxAge: 365 * DAY });
  return others.length < marks.length;
}

/** Which of these accounts signed in with this browser since their contact last changed. */
export const browserKnows = bySystem(knownHere);
async function knownHere(trx: Trx, request: FastifyRequest, accountIds: string[]): Promise<Set<string>> {
  const marks = marksIn(request);
  if (!marks.length) return new Set();
  const rows = await trx.selectFrom("account").where("id", "in", accountIds).select(["id", "browserEpoch"]).execute();
  return new Set(
    rows.filter((row) => marksOf(row.id, row.browserEpoch).some((mark) => marks.includes(mark))).map((row) => row.id),
  );
}

/**
 * Opens a session and gives the browser its cookie. The database keeps only a hash of it.
 * A banned person gets a short session that opens only the appeal and their own data.
 */
export const startSession = bySystem(openSession);
async function openSession(
  trx: Trx,
  request: FastifyRequest,
  reply: FastifyReply,
  accountId: string,
  withPasskey = false,
) {
  const account = await trx
    .selectFrom("account")
    .where("id", "=", accountId)
    .select((eb) => [
      "id",
      "status",
      "displayName as name",
      "language",
      "browserEpoch",
      eb.exists(eb.selectFrom("session").where("accountId", "=", accountId).select("session.id")).as("returning"),
    ])
    .executeTakeFirstOrThrow();
  if (account.status === "deleted") throw new AppError("ACCOUNT_CLOSED");
  const appealOnly = account.status === "suspended";
  const days = appealOnly ? 1 : 30;
  const token = newToken();
  const session = await trx
    .insertInto("session")
    .values({
      accountId,
      tokenHash: sha256(token),
      withPasskey,
      scope: appealOnly ? "appeal" : "full",
      device: request.headers["user-agent"]?.slice(0, 200) ?? null,
      expiresAt: sql`now() + make_interval(days => ${days})`,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await recordSecurity(trx, request, "sign_in", accountId, { withPasskey, session: session.id, appealOnly });
  const known = rememberBrowser(request, reply, accountId, account.browserEpoch);
  if (account.returning && !known) await notify(trx, accountId, "security", "new_sign_in", session.id);
  reply.setCookie(SESSION_COOKIE, token, { ...cookie, httpOnly: true, maxAge: days * DAY });
  // Readable by pages, so they know to ask for the account. It proves nothing.
  reply.setCookie("signed_in", "1", { ...cookie, maxAge: days * DAY });
  return {
    id: account.id,
    name: account.name,
    language: account.language,
    appealOnly,
    noticeNeeded: !appealOnly && (await noticeNeeded(trx, accountId)),
  };
}

/** A browser drops a __Host- cookie only when it is cleared with the attributes it was set with. */
export const forget = (reply: FastifyReply) => {
  reply.clearCookie(SESSION_COOKIE, { ...cookie, httpOnly: true }).clearCookie("signed_in", cookie);
};

export const readNominee = async (trx: Trx) => {
  // Row rules show only the person's own.
  const row = await trx
    .selectFrom("nominee")
    .select(["name", "relation", "contactEncrypted", "updatedAt"])
    .executeTakeFirst();
  return row
    ? { name: row.name, relation: row.relation, contact: decrypt(row.contactEncrypted), updatedAt: row.updatedAt }
    : null;
};
