import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asAccount, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, limit, signedIn } from "../../http.ts";
import { evaluateOffer } from "../../publishing.ts";
import { allowedPapers } from "./authority.ts";
import { submitOffer } from "./lifecycle.ts";

/** Drafts sent for checking in one request. The page asks again until none is left. */
const AT_ONCE = 50;

/** The open listings that one uploaded file made, of the person who asks. */
async function madeBy(trx: Trx, importId: string, accountId: string) {
  const { rows } = await sql<{ id: string; status: string; sellerRole: string; type: string; proven: boolean }>`
    select o.id, o.status, o.seller_role, p.type,
      exists (select 1 from authority a where a.offer_id = o.id and a.revoked_at is null and a.result in ('pending', 'passed')) as proven
    from listing_import i join listing_import_row r on r.import_id = i.id
      join offer o on o.id = r.offer_id join property p on p.id = o.property_id
    where i.id = ${importId} and i.account_id = ${accountId} and o.seller_id = ${accountId}
      and o.status in ('draft', 'checking', 'live', 'paused')
    order by r.line`.execute(trx);
  return rows;
}

/** A whole society or building from one file: one paper for all of it, and one press to send it. */
export function group(app: FastifyInstance) {
  const { db } = app;

  /** The same paper for every listing of the file that has none. A reviewer sees that it is meant for all. */
  app.post("/imports/:id/paper", { config: { who: "active" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    const body = z
      .strictObject({ kind: z.enum(["title", "power_of_attorney"]), documentId: z.uuid() })
      .parse(request.body);
    const person = signedIn(request);
    await limit(db, `authority:${person.id}`, 20, 86_400);
    return change(request, async (trx) => {
      const document = await trx
        .selectFrom("document")
        .where("id", "=", body.documentId)
        .where("accountId", "=", person.id)
        .where("state", "in", ["checking", "ready"])
        .select("id")
        .executeTakeFirst();
      if (!document) throw new AppError("NOT_FOUND");
      const offers = (await madeBy(trx, id, person.id)).filter(
        (offer) =>
          !offer.proven &&
          allowedPapers(offer.sellerRole as Parameters<typeof allowedPapers>[0], offer.type).includes(body.kind),
      );
      if (!offers.length) throw new AppError("WRONG_STEP");
      await trx
        .insertInto("authority")
        .values(offers.map((offer) => ({ offerId: offer.id, kind: body.kind, documentId: document.id })))
        .execute();
      for (const offer of offers) if (offer.status !== "draft") await evaluateOffer(trx, offer.id);
      return { given: offers.length };
    });
  });

  /** Sends the drafts for checking. One that lacks something stays a draft and holds up no other. */
  app.post("/imports/:id/submit", { config: { who: "active" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    const { after } = z.strictObject({ after: z.uuid().optional() }).parse(request.body ?? {});
    const person = signedIn(request);
    await limit(db, `import-submit:${person.id}`, 60, 3600);
    const drafts = (await asAccount(db, person.id, (trx) => madeBy(trx, id, person.id))).filter(
      (offer) => offer.status === "draft",
    );
    const from = after ? drafts.findIndex((offer) => offer.id === after) + 1 : 0;
    const chosen = drafts.slice(from, from + AT_ONCE);
    const lacking: { id: string; code: string }[] = [];
    for (const { id: offerId } of chosen) {
      try {
        await asAccount(db, person.id, (trx) => submitOffer(trx, person, offerId));
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        lacking.push({ id: offerId, code: error.code });
      }
    }
    // Those that were sent are no drafts any more, so the next request goes on after the last that stayed.
    return { sent: chosen.length - lacking.length, lacking, more: from + AT_ONCE < drafts.length };
  });
}
