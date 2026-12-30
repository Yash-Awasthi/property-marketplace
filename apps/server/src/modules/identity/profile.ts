import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { decrypt } from "../../crypto.ts";
import { asAccount, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, signedIn } from "../../http.ts";
import { restrictionOf } from "../../restriction.ts";
import { settings } from "../../settings.ts";
import { storageOf } from "../../storage.ts";
import { textProblems } from "../../words.ts";
import { masked } from "./fresh.ts";
import { language, noticeNeeded, ownContact } from "./shared.ts";

/** A name carries no phone number, link or wanted group, like every other public text. */
export function checkName(field: string, name: string): void {
  const [problem] = textProblems(name);
  if (!problem) return;
  const contactDetails = problem === "contact_details";
  throw new AppError("BAD_REQUEST", {
    fields: { [field]: contactDetails ? "Leave out phone numbers, emails and links" : "Change the marked words" },
    problems: { [field]: { code: contactDetails ? "contact_in_text" : "words" } },
  });
}

interface Verification {
  result: string;
  expiresAt: Date | null;
  revokedAt: Date | null;
}

export function checkState({ result, expiresAt, revokedAt }: Verification) {
  if (revokedAt) return "revoked";
  if (result === "pending") return "waiting";
  if (result === "failed") return "failed";
  const left = expiresAt ? expiresAt.getTime() - Date.now() : Number.POSITIVE_INFINITY;
  if (result === "expired" || left <= 0) return "ended";
  return left <= settings.checkReminderDays * 86_400_000 ? "ends_soon" : "passed";
}

/** The person's contacts, shortened, each with the change that waits for it. Only inside asAccount. */
async function contactsOf(trx: Trx) {
  const own = await ownContact(trx);
  // Row rules show only the person's own.
  const waiting = await trx
    .selectFrom("contactChange")
    .where("waitingUntil", "is not", null)
    .where("stoppedAt", "is", null)
    .where("doneAt", "is", null)
    .select(["id", "kind", "waitingUntil", "newEncrypted"])
    .execute();
  return (["phone", "email"] as const).flatMap((kind) => {
    const value = own[kind];
    const next = waiting.find((row) => row.kind === kind);
    if (!value && !next) return [];
    return {
      kind,
      shown: value ? masked({ kind, value }) : "",
      change: next
        ? {
            id: next.id,
            waitingUntil: next.waitingUntil!,
            to: masked({ kind, value: decrypt(next.newEncrypted) }),
          }
        : null,
    };
  });
}

export function profile(app: FastifyInstance) {
  const { db } = app;

  app.get("/me", async (request) => {
    const person = signedIn(request);
    const checks = await db
      .selectFrom("verification")
      .where("accountId", "=", person.id)
      .distinctOn("kind")
      .select(["kind", "result", "checkedAt", "expiresAt", "revokedAt"])
      .orderBy("kind")
      .orderBy("createdAt", "desc")
      .execute();
    const account = await db
      .selectFrom("account")
      .where("id", "=", person.id)
      .select(["quietFrom", "quietTo", "noticeLanguage", "deleteAfter", "homeDistrictId"])
      .executeTakeFirstOrThrow();
    const { quietFrom, quietTo, deleteAfter } = account;
    return {
      id: person.id,
      name: person.name,
      language: person.language,
      roles: person.roles,
      checks: checks.map(({ revokedAt, ...check }) => ({ ...check, state: checkState({ ...check, revokedAt }) })),
      quietFrom,
      quietTo,
      noticeLanguage: account.noticeLanguage ?? person.language,
      homeDistrictId: account.homeDistrictId,
      ...(await restrictionOf(db, person)),
      deleteAfter,
      noticeNeeded: person.state !== "suspended" && (await noticeNeeded(db, person.id)),
      ...(await asAccount(db, person.id, async (trx) => ({
        contacts: await contactsOf(trx),
        storage: await storageOf(trx, person.id),
      }))),
    };
  });

  app.patch("/me", async (request) => {
    const body = z
      .object({
        name: z.string().trim().min(1).max(80),
        language,
        noticeLanguage: language,
        quietFrom: z.int().min(0).max(23),
        quietTo: z.int().min(0).max(23),
        homeDistrictId: z.uuid().nullable(),
      })
      .partial()
      .strict()
      .parse(request.body);
    if (!Object.values(body).some((value) => value !== undefined)) {
      throw new AppError("BAD_REQUEST", {
        fields: { profile: "Nothing was changed" },
        problems: { profile: { code: "nothing_changed" } },
      });
    }
    if (body.name) checkName("name", body.name);
    if (body.homeDistrictId) {
      const found = await db
        .selectFrom("locality")
        .where("id", "=", body.homeDistrictId)
        .where("kind", "=", "district")
        .select("id")
        .executeTakeFirst();
      if (!found) throw new AppError("BAD_REQUEST", { fields: { homeDistrictId: "Choose a district from the list" } });
    }
    return change(request, (trx, person) =>
      trx
        .updateTable("account")
        .set({
          displayName: body.name,
          language: body.language,
          // Without a choice of its own the language of notices stays what it was, whatever page is open.
          noticeLanguage: body.noticeLanguage ?? (body.language && sql<string>`coalesce(notice_language, language)`),
          quietFrom: body.quietFrom,
          quietTo: body.quietTo,
          homeDistrictId: body.homeDistrictId,
        })
        .where("id", "=", person.id)
        .returning([
          "displayName as name",
          "language",
          sql<string>`coalesce(notice_language, language)`.as("noticeLanguage"),
          "quietFrom",
          "quietTo",
          "homeDistrictId",
        ])
        .executeTakeFirstOrThrow(),
    );
  });
}
