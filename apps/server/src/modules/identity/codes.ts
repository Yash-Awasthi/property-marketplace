import { createHash, randomBytes, randomInt } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { bySystem } from "../../acting.ts";
import { keyedHash, same } from "../../crypto.ts";
import { type Db, now, sql } from "../../db.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { languageOf } from "../../http.ts";
import { addressOf, codesRunLow, count, countSms, limit, today, untilMidnight } from "../../limits.ts";
import { settings } from "../../settings.ts";
import { type CodeWay, canReach, codeSms, sendCodeText, sendText, smsToo } from "../../sms.ts";
import { accountOf, browserKnows } from "./shared.ts";

const HOUR = 3600;
const MINUTES = 5;
const ASKED = env.NODE_ENV === "production" ? "__Host-code" : "code_asked";
const cookie = { path: "/", httpOnly: true, sameSite: "lax", secure: env.NODE_ENV === "production" } as const;

export interface Contact {
  kind: "phone" | "email";
  value: string;
}
/** A code is good for one thing only: a sign-in code never confirms an open session, nor the other way round. */
type Use = "sign_in" | "fresh" | "contact";
export const secret = (use: Use, to: string, code: string) =>
  keyedHash(use === "sign_in" ? `${to}:${code}` : `${use}:${to}:${code}`);
export const CODE_MINUTES = MINUTES;
export const newCode = () => String(randomInt(1_000_000)).padStart(6, "0");

export const CODE_TEXT = {
  en: (code: string) => `${code} is your sign-in code. It lasts ${MINUTES} minutes. Never share it with anyone.`,
  hi: (code: string) => `${code} आपका साइन-इन कोड है। यह ${MINUTES} मिनट चलेगा। इसे किसी को न बताएँ।`,
};

const zeroBits = (hash: Buffer) => {
  const first = hash.findIndex((byte) => byte !== 0);
  return first < 0 ? hash.length * 8 : first * 8 + Math.clz32(hash[first]!) - 24;
};
const signed = (salt: string, ends: string, about: string) =>
  keyedHash(`small-task:${salt}:${ends}:${about}`).toString("base64url");

/** Work for the browser that costs an attacker time and a person a moment. The salt holds its size. */
function smallTask(bits: number, about: string): AppError {
  const salt = `${randomBytes(12).toString("hex")}-${bits}`;
  const ends = String(Date.now() + settings.smallTask.minutes * 60_000);
  return new AppError("SMALL_TASK", { extra: { task: { salt, bits, ends, signature: signed(salt, ends, about) } } });
}

/** True when the request carries the answer to a task that was given for the same thing. Each is good once. */
async function solved(db: Db, request: FastifyRequest, about: string): Promise<boolean> {
  const [salt, answer, ends, signature] = String(request.headers["small-task"] ?? "").split(".");
  if (!salt || !answer || !ends || !signature || Number(ends) < Date.now()) return false;
  if (!same(Buffer.from(signature), Buffer.from(signed(salt, ends, about)))) return false;
  const hash = createHash("sha256").update(`${salt}:${answer}`).digest();
  if (zeroBits(hash) < Number(salt.split("-")[1])) return false;
  return (await count(db, `task:${salt}`, settings.smallTask.minutes * 60)).hits === 1;
}

/**
 * Counts who asks a code for whom. Too much is answered with a task and never with a refusal,
 * so nobody can lock another person out by asking for that person's codes.
 */
export async function weigh(db: Db, request: FastifyRequest, to: string, isNew: () => Promise<boolean>): Promise<void> {
  const hash = keyedHash(to).toString("hex");
  const address = addressOf(request);
  const about = `${hash}:${address}`;
  const { codes, smallTask: task } = settings;
  await limit(db, `code:from:${address}`, codes.perAddress, HOUR);
  if (await solved(db, request, about)) return;

  const byThis = (await count(db, `code:pair:${about}`, HOUR)).hits - codes.perRequester;
  const byAll = (await count(db, `code:to:${hash}`, HOUR)).hits - codes.perRequester;
  // Whether a number is new shows in the count only, and from then on in the same way for every number.
  const { hits: strangers } = await count(db, `code:new:${address}`, HOUR, (await isNew()) ? 1 : 0);
  // Then everybody works first, so that what is left of the day's messages lasts.
  const low = !to.includes("@") && (await codesRunLow(db));
  if (byThis > 0) throw smallTask(Math.min(task.bits + byThis, task.mostBits), about);
  if (byAll > 0 || strangers > codes.newPerAddress || low) throw smallTask(task.bits, about);
}

/** The account of this contact, and whether this browser has signed in to it. */
export async function knownTo(db: Db, request: FastifyRequest, to: string) {
  return db.transaction().execute(async (trx) => {
    const account = await accountOf(trx, to);
    return { account, ours: !!account && (await browserKnows(trx, request, [account])).has(account) };
  });
}

/** Refuses before anything is saved, when no message could leave. */
export async function mayText(db: Db, request: FastifyRequest, { kind, value }: Contact): Promise<void> {
  if (!canReach(value)) throw new AppError(kind === "phone" ? "NO_SMS" : "NO_EMAIL");
  // A browser that signed in here before is not counted, so nobody can lock out another person.
  if (!(await knownTo(db, request, value)).ours) {
    const bucket = `code:day:${keyedHash(value).toString("hex")}:${today()}`;
    const { hits, wait } = await count(db, bucket, untilMidnight());
    if (hits > settings.codes.perNumberDay) throw new AppError("TOO_MANY", { extra: { retryAfter: wait } });
  }
  if (kind === "phone" && !(await countSms(db, "code"))) {
    request.log.error("the total of text messages for today is used up");
    throw new AppError("NO_SMS");
  }
}

export async function textCode(
  request: FastifyRequest,
  to: string,
  code: string,
  by?: "sms",
  took?: (messageId: string) => void,
): Promise<CodeWay> {
  const language = languageOf(request) === "hi" ? "hi" : "en";
  try {
    return await sendCodeText(to, CODE_TEXT[language](code), code, language, by, took);
  } catch (error) {
    request.log.error({ err: error }, "code not sent");
    throw new AppError("NOT_SENT");
  }
}

/** Sends a code. It works only in the browser that asked, so nobody can use up another person's tries. */
export const sendCode = bySystem(makeCode);
async function makeCode(
  db: Db,
  request: FastifyRequest,
  reply: FastifyReply,
  use: Use,
  contact: Contact,
  by?: "sms",
): Promise<CodeWay> {
  const to = contact.value;
  await mayText(db, request, contact);
  const code = newCode();
  const { id } = await db
    .insertInto("signInCode")
    .values({
      contactHash: keyedHash(to),
      codeHash: secret(use, to, code),
      usedFor: use,
      expiresAt: sql`now() + make_interval(mins => ${MINUTES})`,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  let messageId: string | undefined;
  const way = await textCode(request, to, code, by, (given) => {
    messageId = given;
  });
  if (messageId) await db.updateTable("signInCode").set({ messageId }).where("id", "=", id).execute();
  reply.setCookie(ASKED, id, { ...cookie, maxAge: MINUTES * 60 });
  return way;
}

/**
 * WhatsApp could not deliver a code, so an SMS takes its place. We keep no code, only its hash, so it is a new one:
 * the browser that asked still holds the row. Only the last code of a number that nobody used counts.
 */
export const codeUndelivered = bySystem(async (db: Db, messageId: string, to: string): Promise<boolean> => {
  if (!smsToo(to, "whatsapp")) return false;
  const code = newCode();
  const row = await db
    .updateTable("signInCode")
    .set({ messageId: null })
    .where("messageId", "=", messageId)
    .where("contactHash", "=", keyedHash(to))
    .where("usedAt", "is", null)
    .where("expiresAt", ">", now)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom("signInCode as later")
            .whereRef("later.contactHash", "=", "signInCode.contactHash")
            .whereRef("later.createdAt", ">", "signInCode.createdAt")
            .select("later.id"),
        ),
      ),
    )
    .returning(["id", "usedFor"])
    .executeTakeFirst();
  if (!row?.usedFor || !(await countSms(db, "code"))) return false;
  await db
    .updateTable("signInCode")
    .set({ codeHash: secret(row.usedFor as Use, to, code) })
    .where("id", "=", row.id)
    .execute();
  const { account } = await db.transaction().execute(async (trx) => ({ account: await accountOf(trx, to) }));
  const person =
    account &&
    (await db
      .selectFrom("account")
      .where("id", "=", account)
      .select(["language", "noticeLanguage"])
      .executeTakeFirst());
  const language = person && (person.noticeLanguage ?? person.language) === "hi" ? "hi" : "en";
  await sendText(to, codeSms(CODE_TEXT[language](code), code), "sign_in_code", language);
  return true;
});

/** The id of the code if it is right. Counted outside of any transaction, so a wrong try is never forgotten. */
export const tryCode = bySystem(checkCode);
async function checkCode(
  db: Db,
  request: FastifyRequest,
  use: Use,
  to: string,
  code: string,
  /** Called when a real code was guessed at and missed. */
  missed?: () => Promise<void>,
): Promise<string | null> {
  const asked = request.cookies[ASKED];
  if (!asked || !/^[0-9a-f-]{36}$/.test(asked)) return null;
  const attempt = await db
    .updateTable("signInCode")
    .set((eb) => ({ attempts: eb("attempts", "+", 1) }))
    .where("id", "=", asked)
    .where("contactHash", "=", keyedHash(to))
    .where("usedAt", "is", null)
    .where("expiresAt", ">", now)
    .where("attempts", "<", 5)
    .returning(["id", "codeHash"])
    .executeTakeFirst();
  if (!attempt) return null;
  if (same(attempt.codeHash, secret(use, to, code))) return attempt.id;
  await missed?.();
  return null;
}

/** Each code is good once. */
export const useCode = bySystem(endCode);
async function endCode(db: Db, id: string): Promise<void> {
  const used = await db
    .updateTable("signInCode")
    .set({ usedAt: now })
    .where("id", "=", id)
    .where("usedAt", "is", null)
    .returning("id")
    .executeTakeFirst();
  if (!used) throw new AppError("CODE_WRONG");
}
