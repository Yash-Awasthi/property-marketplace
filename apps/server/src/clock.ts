import { type Db, now, sql } from "./db.ts";
import { remove } from "./files.ts";
import { announce } from "./live.ts";
import { filters, search } from "./modules/search.ts";
import { notify } from "./notify.ts";
import { evaluateSeller, setStatus } from "./publishing.ts";
import { sendOutside } from "./senders.ts";
import { settings } from "./settings.ts";
import { noticeText } from "./templates.ts";

const BATCH = 200;

/** Asks sellers whether a property is still available, hides it if they do not answer, and later ends it. */
export async function reviewAvailability(db: Db): Promise<void> {
  const soon = await db
    .selectFrom("offer")
    .where("status", "=", "live")
    .where("availabilityConfirmedAt", "<", sql<Date>`now() - make_interval(days => ${settings.reconfirmDays - 2})`)
    .where("availabilityConfirmedAt", ">=", sql<Date>`now() - make_interval(days => ${settings.reconfirmDays})`)
    .select(["id", "sellerId", "availabilityConfirmedAt"])
    .limit(BATCH)
    .execute();
  for (const offer of soon) {
    const round = offer.availabilityConfirmedAt!.getTime();
    await db.transaction().execute((trx) =>
      notify(trx, offer.sellerId, "offers", "confirm_available", `confirm:${offer.id}:${round}`, {
        offerId: offer.id,
      }),
    );
  }
  for (const [from, to, days, template] of [
    ["live", "paused", settings.reconfirmDays, "offer_paused"],
    ["paused", "expired", settings.reconfirmDays + settings.expireAfterPausedDays, "offer_expired"],
  ] as const) {
    const late = await db
      .selectFrom("offer")
      .where("status", "=", from)
      .where("availabilityConfirmedAt", "<", sql<Date>`now() - make_interval(days => ${days})`)
      .select("id")
      .limit(BATCH)
      .execute();
    for (const { id } of late) {
      await db.transaction().execute(async (trx) => {
        // The seller may have confirmed a moment ago.
        const still = await trx
          .selectFrom("offer")
          .where("id", "=", id)
          .where("status", "=", from)
          .where("availabilityConfirmedAt", "<", sql<Date>`now() - make_interval(days => ${days})`)
          .select(["sellerId", "availabilityConfirmedAt"])
          .forUpdate()
          .executeTakeFirst();
        if (!still) return;
        await setStatus(trx, id, to, "not_confirmed");
        await notify(
          trx,
          still.sellerId,
          "offers",
          template,
          `${to}:${id}:${still.availabilityConfirmedAt!.getTime()}`,
          { offerId: id },
        );
      });
    }
  }
}

/** Hides offers whose seller's identity or registration has ended. */
export async function endOldChecks(db: Db): Promise<void> {
  const { rows } = await sql<{ sellerId: string }>`
    select distinct o.seller_id from offer o join verification v on v.account_id = o.seller_id
    where o.status = 'live' and v.result = 'passed' and v.expires_at <= now()
      and not exists (select 1 from verification n where n.account_id = v.account_id and n.kind = v.kind
        and n.result = 'passed' and (n.expires_at is null or n.expires_at > now()))
      and (v.kind = 'identity' or (o.seller_role = 'broker' and v.kind = 'rera_agent') or (o.seller_role = 'builder' and v.kind in ('business', 'rera_project')))
    limit ${BATCH}`.execute(db);
  for (const { sellerId } of rows) await db.transaction().execute((trx) => evaluateSeller(trx, sellerId));
}

/** Warns every administrator when most of a legal deadline has passed. */
export async function raiseLateComplaints(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const late = await trx
      .updateTable("complaint")
      .set({ escalatedAt: now })
      .where("resolvedAt", "is", null)
      .where("escalatedAt", "is", null)
      .where((eb) =>
        eb.or([
          eb(now, ">=", sql<Date>`created_at + (resolve_by - created_at) * ${settings.complaint.escalateAt}::float`),
          eb.and([
            eb("acknowledgedAt", "is", null),
            eb(
              now,
              ">=",
              sql<Date>`created_at + (acknowledge_by - created_at) * ${settings.complaint.escalateAt}::float`,
            ),
          ]),
        ]),
      )
      .returning(["id", "number"])
      .execute();
    if (!late.length) return;
    const admins = await trx.selectFrom("accountRole").where("role", "=", "admin").select("accountId").execute();
    for (const { id, number } of late) {
      for (const { accountId } of admins)
        await notify(trx, accountId, "complaints", "complaint_late", `late:${id}`, { number });
    }
  });
}

/** Sends waiting notices that leave the site. Each is locked, so two workers never send one twice. */
export async function sendNotices(db: Db): Promise<number> {
  let sent = 0;
  for (; sent < BATCH; sent++) {
    const more = await db.transaction().execute(async (trx) => {
      const notice = await trx
        .selectFrom("notification")
        .innerJoin("account", "account.id", "notification.accountId")
        .where("notification.sentAt", "is", null)
        .where("notification.createdAt", ">", sql<Date>`now() - interval '1 day'`)
        .select([
          "notification.id",
          "notification.accountId",
          "notification.channel",
          "notification.template",
          "account.language",
        ])
        .orderBy("notification.createdAt")
        .limit(1)
        .forUpdate("notification")
        .skipLocked()
        .executeTakeFirst();
      if (!notice) return false;
      await trx.updateTable("notification").set({ sentAt: now }).where("id", "=", notice.id).execute();
      await sendOutside(trx, {
        accountId: notice.accountId,
        channel: notice.channel,
        text: noticeText(notice.template, notice.language),
        url: `/${notice.language}/account/notices`,
      }).catch((error) => console.error("notice not sent", notice.id, (error as Error).message));
      return true;
    });
    if (!more) break;
  }
  return sent;
}

/** At most one alert for each saved search in its chosen period, and only for what is still offered. */
export async function sendSearchAlerts(db: Db): Promise<void> {
  const due = await db
    .selectFrom("savedSearch")
    .innerJoin("account", "account.id", "savedSearch.accountId")
    .where("account.status", "=", "active")
    .where("savedSearch.frequency", "!=", "off")
    .where(
      sql<boolean>`saved_search.last_sent_at < now() - case saved_search.frequency when 'instant' then interval '1 minute' when 'daily' then interval '1 day' else interval '7 days' end`,
    )
    .where(
      sql<boolean>`coalesce((select given from consent c where c.account_id = saved_search.account_id and c.purpose = 'alerts' order by recorded_at desc limit 1), true)`,
    )
    .select(["savedSearch.id", "savedSearch.accountId", "savedSearch.filters", "savedSearch.lastSentAt"])
    .limit(BATCH)
    .execute();
  for (const saved of due) {
    const input = filters.safeParse(saved.filters);
    if (!input.success) continue;
    const newest = await search(db, { ...input.data, sort: "newest" }, 20, 0);
    const fresh = newest.filter((item) => item.published > saved.lastSentAt!);
    await db.transaction().execute(async (trx) => {
      const mine = await trx
        .updateTable("savedSearch")
        .set({ lastSentAt: now })
        .where("id", "=", saved.id)
        // JavaScript keeps milliseconds and PostgreSQL microseconds, so plain equality never matches.
        .where(sql<Date>`date_trunc('milliseconds', last_sent_at)`, "=", saved.lastSentAt!)
        .returning("id")
        .executeTakeFirst();
      if (mine && fresh.length) {
        await notify(
          trx,
          saved.accountId,
          "alerts",
          "search_match",
          `search:${saved.id}:${saved.lastSentAt!.getTime()}`,
          {
            searchId: saved.id,
            count: fresh.length,
          },
        );
      }
    });
  }
}

export async function remindVisits(db: Db): Promise<void> {
  const rows = await db
    .selectFrom("visit")
    .innerJoin("conversation", "conversation.id", "visit.conversationId")
    .where("visit.status", "=", "confirmed")
    .where("visit.startsAt", ">", now)
    .where("visit.startsAt", "<", sql<Date>`now() + interval '3 hours'`)
    .select([
      "visit.id",
      "visit.startsAt",
      "conversation.id as conversationId",
      "conversation.buyerId",
      "conversation.sellerId",
    ])
    .execute();
  for (const visit of rows) {
    await db.transaction().execute(async (trx) => {
      for (const accountId of [visit.buyerId, visit.sellerId]) {
        await notify(trx, accountId, "visits", "visit_soon", `soon:${visit.id}:${visit.startsAt.getTime()}`, {
          conversationId: visit.conversationId,
        });
      }
    });
  }
}

/** A call nobody answered in a minute is a missed call, even if the caller's browser closed. */
export async function endUnansweredCalls(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const rows = await trx
      .updateTable("callRecord")
      .set({ outcome: "missed", endedAt: now })
      .where("outcome", "=", "ringing")
      .where("startedAt", "<", sql<Date>`now() - interval '1 minute'`)
      .returning(["id", "conversationId", "startedBy"])
      .execute();
    for (const call of rows) {
      const chat = await trx
        .selectFrom("conversation")
        .where("id", "=", call.conversationId)
        .select(["buyerId", "sellerId"])
        .executeTakeFirstOrThrow();
      const other = chat.buyerId === call.startedBy ? chat.sellerId : chat.buyerId;
      await notify(trx, other, "messages", "missed_call", `call:${call.id}`, { conversationId: call.conversationId });
      await announce(trx, {
        type: "call.changed",
        to: [chat.buyerId, chat.sellerId],
        data: { conversationId: call.conversationId, callId: call.id, outcome: "missed", ended: true },
      });
    }
  });
}

/** Refunds a plan by itself when a check took longer than the plan promised. */
export async function refundBrokenPromises(db: Db): Promise<void> {
  const { rows } = await sql<{ paymentId: string; accountId: string; amount: number }>`
    select distinct on (p.id) p.id as payment_id, s.account_id, p.amount_paise as amount
    from subscription s
    join payment p on p.subscription_id = s.id and p.status = 'paid'
    join offer o on o.seller_id = s.account_id and o.status = 'checking'
    join offer_check c on c.offer_id = o.id and c.result = 'pending' and c.kind in ('location', 'words', 'tribal_land', 'rera', 'authority')
      and c.reason is distinct from 'not_started'
    where s.ends_at > now()
      and (s.terms_copy -> 'promises' ->> 'checkHours')::int is not null
      and c.updated_at < now() - make_interval(hours => (s.terms_copy -> 'promises' ->> 'checkHours')::int)
      and c.updated_at >= s.starts_at
      and not exists (select 1 from refund r where r.payment_id = p.id and r.status <> 'failed')
    limit ${BATCH}`.execute(db);
  for (const row of rows) {
    await db.transaction().execute(async (trx) => {
      await trx
        .insertInto("refund")
        .values({
          paymentId: row.paymentId,
          amountPaise: row.amount,
          reason: "A check took longer than the plan promised",
          automatic: true,
          dueAt: sql`now() + interval '7 days'`,
        })
        .execute();
      await notify(trx, row.accountId, "offers", "refund_started", `refund:${row.paymentId}`, {
        paymentId: row.paymentId,
      });
    });
  }
}

/** Deletes what is no longer needed. Papers held for a case stay. */
export async function deleteOldData(db: Db): Promise<void> {
  await db.deleteFrom("signInCode").where("expiresAt", "<", sql<Date>`now() - interval '1 day'`).execute();
  await db.deleteFrom("requestKey").where("createdAt", "<", sql<Date>`now() - interval '7 days'`).execute();
  await db.deleteFrom("rateLimit").where("resetsAt", "<", now).execute();
  await db.deleteFrom("passkeyChallenge").where("expiresAt", "<", now).execute();
  await db.deleteFrom("visitShare").where("expiresAt", "<", now).execute();
  await db.deleteFrom("session").where("expiresAt", "<", sql<Date>`now() - interval '1 year'`).execute();

  const papers = await db
    .updateTable("document")
    .set({ state: "rejected", rejectedReason: "deleted_after_checks", deleteAfter: null })
    .where("deleteAfter", "<", now)
    .where("heldForCase", "is", null)
    .returning("storageKey")
    .execute();
  for (const { storageKey } of papers) await remove(storageKey);

  const abandoned = await db
    .deleteFrom("media")
    .where("state", "=", "uploading")
    .where("createdAt", "<", sql<Date>`now() - interval '7 days'`)
    .returning("id")
    .execute();
  for (const { id } of abandoned) await remove(`incoming/${id}`);

  // The law asks for one year of records. After that nothing in the row points to a person.
  await db
    .updateTable("account")
    .set({ phoneEncrypted: null, emailEncrypted: null })
    .where("status", "=", "deleted")
    .where("deletedAt", "<", sql<Date>`now() - interval '1 year'`)
    .where((eb) => eb.or([eb("phoneEncrypted", "is not", null), eb("emailEncrypted", "is not", null)]))
    .execute();
}

/** Middle asking price for each place and kind this month. The website hides months with few records. */
export async function measurePrices(db: Db): Promise<void> {
  await sql`
    insert into locality_price (locality_id, month, type, intent, record_count, median_paise_per_sqft)
    select p.locality_id, date_trunc('month', now() at time zone 'Asia/Kolkata')::date, p.type, o.intent, count(*),
      greatest(1, round(percentile_cont(0.5) within group (order by o.price_paise / p.area_sqft)))::bigint
    from offer o join property p on p.id = o.property_id
    where o.status = 'live'
    group by p.locality_id, p.type, o.intent
    on conflict (locality_id, month, type, intent) do update
      set record_count = excluded.record_count, median_paise_per_sqft = excluded.median_paise_per_sqft`.execute(db);
}

const METHOD =
  "Counted from the live database on the first day of the next month. Times are medians in hours. Nothing is left out, including poor results.";

export async function publishTrustReport(db: Db): Promise<void> {
  await sql`
    with period as (
      select date_trunc('month', now() at time zone 'Asia/Kolkata') - interval '1 month' as local_start
    ), span as (
      select local_start::date as month, local_start at time zone 'Asia/Kolkata' as from_time,
        (local_start + interval '1 month') at time zone 'Asia/Kolkata' as to_time from period
    )
    insert into trust_report (month, figures, method, published_at)
    select month, jsonb_build_object(
      'offersPublished', (select count(*) from offer where published_at >= from_time and published_at < to_time),
      'offersRemoved', (select count(*) from audit_event where action = 'offer.remove' and recorded_at >= from_time and recorded_at < to_time),
      'checksFailed', (select count(*) from audit_event where action in ('verification.failed', 'authority.failed') and recorded_at >= from_time and recorded_at < to_time),
      'duplicatesMerged', (select count(*) from property_merge where created_at >= from_time and created_at < to_time),
      'reports', (select count(*) from complaint where created_at >= from_time and created_at < to_time),
      'reportsUpheld', (select count(*) from complaint where resolved_at >= from_time and resolved_at < to_time and outcome = 'upheld'),
      'reportsLate', (select count(*) from complaint where created_at >= from_time and created_at < to_time and coalesce(resolved_at, now()) > resolve_by),
      'medianHoursToDecide', (select round((percentile_cont(0.5) within group (order by extract(epoch from resolved_at - created_at) / 3600))::numeric, 1)
        from complaint where resolved_at >= from_time and resolved_at < to_time)
    ), ${METHOD}, now()
    from span
    on conflict (month) do nothing`.execute(db);
}

const EVERY_MINUTE = [
  endUnansweredCalls,
  raiseLateComplaints,
  remindVisits,
  sendSearchAlerts,
  sendNotices,
  reviewAvailability,
  endOldChecks,
  refundBrokenPromises,
];
const EVERY_HOUR = [deleteOldData, measurePrices, publishTrustReport];

/** One failing task does not stop the others. The next run tries it again. */
export async function tick(db: Db, hourly: boolean): Promise<void> {
  const failures: unknown[] = [];
  for (const task of hourly ? [...EVERY_MINUTE, ...EVERY_HOUR] : EVERY_MINUTE) {
    try {
      await task(db);
    } catch (error) {
      console.error(`task ${task.name} failed`, error);
      failures.push(error);
    }
  }
  if (failures.length) throw new AggregateError(failures, `${failures.length} tasks failed`);
}
