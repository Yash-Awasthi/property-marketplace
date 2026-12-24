import type { FastifyInstance } from "fastify";
import { asAccount } from "../../db.ts";
import { signedIn } from "../../http.ts";
import { recordSecurity } from "../../security.ts";
import { ownContact, readNominee } from "./shared.ts";

type OwnTable = "consent" | "savedProperty" | "savedSearch" | "notification" | "dataRequest";

export function dataExport(app: FastifyInstance) {
  const { db } = app;

  app.get("/me/data", async (request) => {
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => {
      const account = await trx
        .selectFrom("account")
        .where("id", "=", person.id)
        .select(["id", "displayName", "language", "createdAt", "adultConfirmedAt", "quietFrom", "quietTo"])
        .executeTakeFirstOrThrow();
      const all = async (query: { execute: () => Promise<unknown[]> }) => query.execute();
      await recordSecurity(trx, request, "data_downloaded", person.id);
      const own = (table: OwnTable) =>
        trx.selectFrom(table).where("accountId", "=", person.id).selectAll().limit(10_000).execute();
      return {
        account: {
          id: account.id,
          name: account.displayName,
          language: account.language,
          ...(await ownContact(trx)),
          createdAt: account.createdAt,
          adultConfirmedAt: account.adultConfirmedAt,
          quietHours: [account.quietFrom, account.quietTo],
        },
        consents: await own("consent"),
        savedProperties: await own("savedProperty"),
        savedSearches: await own("savedSearch"),
        notifications: await own("notification"),
        dataRequests: await own("dataRequest"),
        offers: await trx.selectFrom("offer").where("sellerId", "=", person.id).selectAll().execute(),
        messages: await trx
          .selectFrom("message")
          .where("senderId", "=", person.id)
          .select(["conversationId", "body", "sentAt"])
          .execute(),
        nominee: await readNominee(trx),
        chats: await all(
          trx
            .selectFrom("conversation")
            .where((eb) => eb.or([eb("buyerId", "=", person.id), eb("sellerId", "=", person.id)]))
            .select(["id", "offerId", "createdAt"]),
        ),
        visits: await all(
          trx
            .selectFrom("visit")
            .innerJoin("conversation", "conversation.id", "visit.conversationId")
            .where((eb) => eb.or([eb("buyerId", "=", person.id), eb("sellerId", "=", person.id)]))
            .select(["visit.id", "visit.conversationId", "visit.startsAt", "visit.status"]),
        ),
        calls: await all(
          trx
            .selectFrom("callRecord")
            .innerJoin("conversation", "conversation.id", "callRecord.conversationId")
            .where((eb) => eb.or([eb("buyerId", "=", person.id), eb("sellerId", "=", person.id)]))
            .select([
              "callRecord.id",
              "callRecord.conversationId",
              "callRecord.medium",
              "callRecord.outcome",
              "callRecord.startedAt",
              "callRecord.endedAt",
            ]),
        ),
        reviews: await all(
          trx
            .selectFrom("review")
            .where((eb) => eb.or([eb("authorId", "=", person.id), eb("subjectId", "=", person.id)]))
            .select(["id", "authorId", "rating", "body", "reply", "createdAt"]),
        ),
        complaints: await all(
          trx
            .selectFrom("complaint")
            .where("raisedBy", "=", person.id)
            .select(["number", "category", "description", "createdAt", "resolvedAt", "outcome"]),
        ),
        papers: await all(
          trx
            .selectFrom("document")
            .where("accountId", "=", person.id)
            .select(["id", "kind", "state", "createdAt", "deleteAfter"]),
        ),
        checks: await all(
          trx
            .selectFrom("verification")
            .where("accountId", "=", person.id)
            .select(["kind", "reference", "result", "checkedAt", "expiresAt", "createdAt"]),
        ),
        sessions: await all(
          trx
            .selectFrom("session")
            .where("accountId", "=", person.id)
            .select(["device", "createdAt", "expiresAt", "revokedAt"]),
        ),
        noticeChoices: await all(
          trx
            .selectFrom("notificationChoice")
            .where("accountId", "=", person.id)
            .select(["topic", "channel", "enabled"]),
        ),
        blocks: await all(
          trx.selectFrom("accountBlock").where("blockerId", "=", person.id).select(["blockedId", "createdAt"]),
        ),
        comparison: await all(
          trx.selectFrom("comparisonItem").where("accountId", "=", person.id).select(["slot", "propertyId"]),
        ),
        referrals: await all(
          trx
            .selectFrom("referral")
            .where("accountId", "=", person.id)
            .select(["professionalId", "propertyId", "status", "createdAt"]),
        ),
        payments: await all(
          trx
            .selectFrom("payment")
            .where("accountId", "=", person.id)
            .select(["amountPaise", "status", "invoiceNumber", "createdAt", "paidAt"]),
        ),
      };
    });
  });
}
