import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { decrypt, keyedHashes, newToken, sha256 } from "../../crypto.ts";
import { sql, type Trx } from "../../db.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { SESSION_COOKIE } from "../../http.ts";
import { notify } from "../../notify.ts";
import { recordSecurity } from "../../security.ts";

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
    }
    ctx.addIssue({ code: "custom", message: "Enter a 10-digit Indian mobile number or an email address" });
    return z.NEVER;
  });

export const language = z.enum(["hi", "en"]);
export const NOTICE_VERSION = "2026-12-draft";
const DAY = 86_400;

/** The account that signs in with this contact, also when it was saved with an earlier key. */
export async function accountOf(trx: Trx, value: string): Promise<string | null> {
  const { rows } = await sql<{
    id: string | null;
  }>`select account_by_contact(${keyedHashes(value)}::bytea[]) as id`.execute(trx);
  return rows[0]?.id ?? null;
}

/** Only inside asAccount: the signed-in person's own phone and email. */
export async function ownContact(trx: Trx) {
  const { rows } = await sql<{ phone: Buffer | null; email: Buffer | null }>`select * from own_contact()`.execute(trx);
  return {
    phone: rows[0]?.phone ? decrypt(rows[0].phone) : null,
    email: rows[0]?.email ? decrypt(rows[0].email) : null,
  };
}

/** Opens a session and gives the browser its cookie. The database keeps only a hash of it. */
export async function startSession(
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
      eb.exists(eb.selectFrom("session").where("accountId", "=", accountId).select("session.id")).as("returning"),
    ])
    .executeTakeFirstOrThrow();
  if (account.status === "suspended" || account.status === "deleted") throw new AppError("ACCOUNT_CLOSED");
  const token = newToken();
  const session = await trx
    .insertInto("session")
    .values({
      accountId,
      tokenHash: sha256(token),
      withPasskey,
      device: request.headers["user-agent"]?.slice(0, 200) ?? null,
      expiresAt: sql`now() + interval '30 days'`,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await recordSecurity(trx, request, "sign_in", accountId, { withPasskey, session: session.id });
  if (account.returning) await notify(trx, accountId, "security", "new_sign_in", session.id);
  reply.setCookie(SESSION_COOKIE, token, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    maxAge: 30 * DAY,
  });
  // Readable by pages, so they know to ask for the account. It proves nothing.
  reply.setCookie("signed_in", "1", { path: "/", sameSite: "lax", maxAge: 30 * DAY });
  return { id: account.id, name: account.name, language: account.language };
}

export const forget = (reply: FastifyReply) => {
  reply.clearCookie(SESSION_COOKIE, { path: "/" }).clearCookie("signed_in", { path: "/" });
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
