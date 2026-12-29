import { type Db, sql, type Trx } from "../db.ts";
import type { OfferIntent } from "../db-types.ts";
import { notify } from "../notify.ts";
import { confirmKey, setStatus } from "../publishing.ts";
import { settings } from "../settings.ts";
import { BATCH } from "./shared.ts";

/** The saved question of this round that also meets the condition on its age. */
const reminder = (age = sql`true`) =>
  sql<boolean>`exists (select 1 from notification n where n.account_id = offer.seller_id and n.dedupe_key = ${confirmKey} and ${age})`;

const olderThan = (days: number) => sql<Date>`now() - make_interval(days => ${days})`;

/** The clock gives this task five minutes. */
const FOR_MS = 4 * 60_000;

/** Asks sellers whether a property is still available, hides it if they do not answer, and later ends it. */
export async function reviewAvailability(db: Db): Promise<void> {
  const end = Date.now() + FOR_MS;
  /** Takes one group after another, as long as they are full and there is time. */
  const all = async (group: () => Promise<number>) => {
    while ((await group()) === BATCH && Date.now() < end);
  };
  await all(() => askGroup(db));

  // The pause waits for the question to be old enough, also when the worker was away.
  const unanswered = reminder(sql`n.created_at <= now() - make_interval(hours => ${settings.pauseAfterAskHours})`);
  await all(() => move(db, "live", "paused", settings.reconfirmDays, unanswered, "offer_paused"));

  // Ended only so long after the question as after a pause on time. Other pauses are not the clock's to end.
  const days = settings.reconfirmDays + settings.expireAfterPausedDays;
  const askedLately = reminder(
    sql`n.created_at > now() - make_interval(days => ${settings.expireAfterPausedDays}, hours => ${settings.pauseAfterAskHours})`,
  );
  const waited = sql<boolean>`offer.closed_reason = 'not_confirmed' and not ${askedLately}`;
  await all(() => move(db, "paused", "expired", days, waited, "offer_expired"));
}

/** Offers that the last day of runs should have asked about or paused, and did not. */
export async function overdueOffers(db: Db): Promise<number> {
  const unanswered = reminder(sql`n.created_at <= now() - make_interval(hours => ${settings.pauseAfterAskHours + 24})`);
  const found = await db
    .selectFrom("offer")
    .where("status", "=", "live")
    .where((eb) =>
      eb.or([
        eb.and([
          eb("availabilityConfirmedAt", "<", olderThan(settings.reconfirmDays - 1)),
          sql<boolean>`not ${reminder()}`,
        ]),
        eb.and([eb("availabilityConfirmedAt", "<", olderThan(settings.reconfirmDays + 1)), unanswered]),
      ]),
    )
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .executeTakeFirstOrThrow();
  return Number(found.n);
}

async function askGroup(db: Db): Promise<number> {
  const toAsk = await db
    .selectFrom("offer")
    .where("status", "=", "live")
    .where("availabilityConfirmedAt", "<", olderThan(settings.reconfirmDays - 2))
    .where(sql<boolean>`not ${reminder()}`)
    .select(["id", "sellerId", confirmKey.as("key")])
    .orderBy("availabilityConfirmedAt")
    .limit(BATCH)
    .execute();
  for (const offer of toAsk) await db.transaction().execute((trx) => ask(trx, offer));
  return toAsk.length;
}

async function ask(trx: Trx, offer: { id: string; sellerId: string; key: string }) {
  const data = { offerId: offer.id };
  await notify(trx, offer.sellerId, "offers", "availability_ask", offer.key, data);
  // The notice on the site is the record of the question, so it is saved whatever the seller has chosen.
  await trx
    .insertInto("notification")
    .values({
      accountId: offer.sellerId,
      topic: "offers",
      template: "availability_ask",
      channel: "site",
      dedupeKey: offer.key,
      data: JSON.stringify(data),
      sentAt: new Date(),
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}

/** Asks every public seller of a property before the usual day, because somebody said that it is gone. */
export async function askAbout(trx: Trx, propertyId: string, intent: OfferIntent) {
  const offers = await trx
    .selectFrom("offer")
    .where("propertyId", "=", propertyId)
    .where("intent", "=", intent)
    .where("status", "=", "live")
    .where(sql<boolean>`not ${reminder()}`)
    .select(["id", "sellerId", confirmKey.as("key")])
    .orderBy("id")
    .execute();
  for (const offer of offers) await ask(trx, offer);
}

async function move(
  db: Db,
  from: "live" | "paused",
  to: "paused" | "expired",
  days: number,
  ready: ReturnType<typeof reminder>,
  template: string,
): Promise<number> {
  const due = (trx: Db | Trx) =>
    trx
      .selectFrom("offer")
      .where("status", "=", from)
      .where("availabilityConfirmedAt", "<", olderThan(days))
      .where(ready);
  const found = await due(db).select("id").limit(BATCH).execute();
  for (const { id } of found) {
    await db.transaction().execute(async (trx) => {
      // The seller may have confirmed a moment ago.
      const still = await due(trx)
        .where("id", "=", id)
        .select(["sellerId", "availabilityConfirmedAt"])
        .forUpdate()
        .executeTakeFirst();
      if (!still) return;
      await setStatus(trx, id, to, "not_confirmed");
      await notify(trx, still.sellerId, "offers", template, `${to}:${id}:${still.availabilityConfirmedAt!.getTime()}`, {
        offerId: id,
      });
    });
  }
  return found.length;
}
