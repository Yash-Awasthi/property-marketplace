import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Db, now, sql } from "./db.ts";
import { env } from "./env.ts";
import { remove } from "./files.ts";
import { enqueue } from "./jobs.ts";
import { announce } from "./live.ts";
import { deleteOldLogs } from "./log-files.ts";
import { measureSystem } from "./metrics.ts";
import { filters, search } from "./modules/search.ts";
import { notify } from "./notify.ts";
import { evaluateSeller, setStatus } from "./publishing.ts";
import { sendOutside } from "./senders.ts";
import { KEPT_FILES, settings } from "./settings.ts";
import { sendText } from "./sms.ts";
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

/** Warns administrators before an order or an incident report is due. Each deadline warns once. */
export async function raiseDuties(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const share = settings.complaint.escalateAt;
    const orders = await trx
      .updateTable("legalOrder")
      .set({ escalatedAt: now })
      .where("decidedAt", "is", null)
      .where("escalatedAt", "is", null)
      .where(now, ">=", sql<Date>`received_at + (due_at - received_at) * ${share}::float`)
      .returning("id")
      .execute();
    const due = orders.map(({ id }) => `order:${id}`);
    for (const [name, end, done] of [
      ["cert_in", "cert_in_due", "cert_in_told_at"],
      ["board", "board_due", "board_report_at"],
    ] as const) {
      const { rows } = await sql<{ id: string }>`
        update data_incident set escalated_for = escalated_for || ${name}::text
        where closed_at is null and ${sql.ref(done)} is null and not ${name} = any(escalated_for)
          and (personal_data or ${name} = 'cert_in')
          and now() >= noticed_at + (${sql.ref(end)} - noticed_at) * ${share}::float
        returning id`.execute(trx);
      due.push(...rows.map(({ id }) => `${name}:${id}`));
    }
    if (!due.length) return;
    const admins = await trx.selectFrom("accountRole").where("role", "=", "admin").select("accountId").execute();
    for (const key of due) {
      for (const { accountId } of admins) {
        const staff = key.startsWith("order:") ? "orders" : "incidents";
        await notify(trx, accountId, "security", "duty_near", key, { staff });
      }
    }
  });
}

/** Tells everyone on an incident's list. The mark and the notice are saved together, so nobody hears twice. */
export async function tellIncidentPeople(db: Db): Promise<void> {
  for (let round = 0; round < 20; round++) {
    const more = await db.transaction().execute(async (trx) => {
      const { rows } = await sql<{ incidentId: string; accountId: string }>`
        update data_incident_person p set told_at = now()
        from (
          select q.incident_id, q.account_id from data_incident_person q join data_incident i on i.id = q.incident_id
          where q.told_at is null and i.tell_people_at is not null
          limit ${BATCH} for update of q skip locked
        ) next
        where p.incident_id = next.incident_id and p.account_id = next.account_id
        returning p.incident_id, p.account_id`.execute(trx);
      for (const row of rows) {
        await notify(trx, row.accountId, "security", "data_incident", `incident:${row.incidentId}`);
      }
      return rows.length === BATCH;
    });
    if (!more) return;
  }
}

/** Writes new account deletions next to the backups, so a restore can apply them again. An id alone tells nothing. */
export async function listDeletions(db: Db, dir = env.BACKUP_DIR): Promise<void> {
  if (!dir) return;
  const rows = await db
    .selectFrom("account")
    .where("status", "=", "deleted")
    .where("deletedAt", ">", sql<Date>`now() - interval '2 days'`)
    .select("id")
    .execute();
  if (!rows.length) return;
  await mkdir(join(dir, "deleted"), { recursive: true });
  for (const { id } of rows) await writeFile(join(dir, "deleted", id), "", { flag: "a" });
}

/** A file whose check kept failing, for example while the scanner was away, is tried again. */
export async function checkFilesAgain(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    for (const [table, job, key] of [
      ["media", "media.process", "mediaId"],
      ["document", "document.process", "documentId"],
    ] as const) {
      const { rows } = await sql<{ id: string }>`
        select f.id from ${sql.table(table)} f
        where f.state = 'checking' and f.created_at < now() - interval '30 minutes'
          and not exists (select 1 from pgboss.job j where j.name = ${job} and j.state in ('created', 'retry', 'active') and j.data ->> ${key} = f.id::text)
        order by f.created_at limit ${BATCH}`.execute(trx);
      for (const { id } of rows) {
        if (job === "media.process") await enqueue(trx, job, { mediaId: id });
        else await enqueue(trx, job, { documentId: id });
      }
    }
  });
}

/** One message an hour at most to the person on call, with everything that is wrong. */
export async function warnOnCall(db: Db, send = sendText, contact = env.ALERT_CONTACT): Promise<void> {
  if (!contact) return;
  const found = await measureSystem(db);
  const wrong = [
    found.jobsFailed > 0 && `${found.jobsFailed} jobs failed`,
    found.oldestJobSeconds > 600 && `jobs wait ${Math.round(found.oldestJobSeconds / 60)} minutes`,
    found.noticesFailed > 0 && `${found.noticesFailed} notices could not be sent`,
    found.complaintsLate > 0 && `${found.complaintsLate} complaints are late`,
    found.ordersNear > 0 && `${found.ordersNear} orders are near or past their time`,
    found.incidentsNear > 0 && `${found.incidentsNear} incident reports are near or past their time`,
    env.BACKUP_DIR && (found.backupHours === null || found.backupHours > 26) && "the last backup is too old",
  ].filter(Boolean);
  if (!wrong.length) return;
  await db.transaction().execute(async (trx) => {
    const { rows } = await sql`
      insert into system_run (name, ran_at, details) values ('alert', now(), ${JSON.stringify({ wrong })}::jsonb)
      on conflict (name) do update set ran_at = now(), details = excluded.details
      where system_run.ran_at < now() - interval '1 hour' returning name`.execute(trx);
    if (rows.length) await send(contact, `${env.SITE_NAME} needs attention: ${wrong.join(", ")}.`, "alert");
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
        .where("notification.attempts", "<", 5)
        .where((eb) => eb.or([eb("notification.nextTryAt", "is", null), eb("notification.nextTryAt", "<=", now)]))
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
        template: notice.template,
        text: noticeText(notice.template, notice.language),
        url: `/${notice.language}/account/notices`,
      }).catch(async (error) => {
        console.error("notice not sent", notice.id, (error as Error).message);
        // 1, 4, 16 and 64 minutes later, then it is given up and counted for the person on call.
        await trx
          .updateTable("notification")
          .set((eb) => ({
            sentAt: null,
            attempts: eb("attempts", "+", 1),
            nextTryAt: sql`now() + make_interval(mins => power(4, attempts)::int)`,
          }))
          .where("id", "=", notice.id)
          .execute();
      });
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
  await db
    .deleteFrom("session")
    .where("expiresAt", "<", sql<Date>`now() - interval '1 year'`)
    .where(sql<boolean>`not is_held(account_id)`)
    .execute();

  // A paper nobody checked has no end date, so its age counts. Chat files end with their chat.
  const papers = await db
    .updateTable("document")
    .set({ state: "rejected", rejectedReason: "deleted_after_checks", deleteAfter: null })
    .where(
      sql<boolean>`coalesce(delete_after, case when kind <> 'chat' then created_at + make_interval(days => ${settings.documentKeepDays}) end) < now()`,
    )
    .where(sql<boolean>`rejected_reason is distinct from 'deleted_after_checks'`)
    .where(
      sql<boolean>`not exists (
        select 1 from offer o
        where o.id in (
          select offer_id from authority where document_id = document.id
          union select offer_id from offer_paper where document_id = document.id
        ) and (
          o.status in ('draft', 'checking', 'live', 'paused')
          or exists (select 1 from offer_event e where e.offer_id = o.id and e.recorded_at > now() - make_interval(days => ${settings.documentKeepDays}))
        )
      )`,
    )
    .where("heldForCase", "is", null)
    .where(sql<boolean>`not is_held(account_id)`)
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
    .where(sql<boolean>`not is_held(id)`)
    .execute();

  // What the seller had deleted goes now. What an order removed keeps its line, so the seller knows why.
  const { rows: evidence } = await sql<{ id: string }>`
    with free as (
      select m.id, m.rejected_reason from media m join offer o on o.id = m.offer_id
      where m.rejected_reason = any(${KEPT_FILES}::text[]) and not is_held(o.seller_id)
    ), gone as (delete from media where id in (select id from free where rejected_reason = 'kept_aside')),
    kept as (update media set rejected_reason = 'removed' where id in (select id from free where rejected_reason <> 'kept_aside'))
    select id from free`.execute(db);
  for (const { id } of evidence) await remove(`held/${id}`);

  await db
    .deleteFrom("securityEvent")
    .where("recordedAt", "<", sql<Date>`now() - interval '1 year'`)
    .where(sql<boolean>`(account_id is null or not is_held(account_id))`)
    .execute();
  if (env.LOG_DIR) await deleteOldLogs(env.LOG_DIR, env.LOG_DAYS);
}

/**
 * Finds unusual behaviour for a reviewer. Each case is written once, and nothing
 * is hidden or blocked by it, because an honest person can look the same.
 */
export async function findSignals(db: Db): Promise<void> {
  // Far below or above the middle price of the same kind of property in the same place.
  await sql`
    insert into fraud_signal (kind, account_id, offer_id, details, fingerprint)
    select 'odd_price', o.seller_id, o.id,
      jsonb_build_object('pricePaise', o.price_paise, 'usualPaise', round(l.median_paise_per_sqft * p.area_sqft)),
      'odd_price|' || o.id || '|' || o.price_paise
    from offer o join property p on p.id = o.property_id
    join locality_price l on l.locality_id = p.locality_id and l.type = p.type and l.intent = o.intent
      and l.month = date_trunc('month', now() at time zone 'Asia/Kolkata')::date and l.record_count >= 10
    where o.status = 'live' and o.price_paise / p.area_sqft not between l.median_paise_per_sqft * 0.4 and l.median_paise_per_sqft * 3
    limit ${BATCH}
    on conflict (fingerprint) do nothing`.execute(db);
  // The same words sent to many people in a day.
  await sql`
    insert into fraud_signal (kind, account_id, details, fingerprint)
    select 'same_message', m.sender_id, jsonb_build_object('chats', count(distinct m.conversation_id)),
      'same_message|' || m.sender_id || '|' || md5(lower(m.body)) || '|' || current_date
    from message m join conversation c on c.id = m.conversation_id
    where m.kind = 'text' and m.sent_at > now() - interval '1 day' and length(m.body) > 20 and m.sender_id = c.seller_id
    group by m.sender_id, md5(lower(m.body)) having count(distinct m.conversation_id) >= 8
    limit ${BATCH}
    on conflict (fingerprint) do nothing`.execute(db);
  // One registration number or one paper used by two accounts.
  await sql`
    insert into fraud_signal (kind, account_id, details, fingerprint)
    select 'same_number', v.account_id, jsonb_build_object('others', array_agg(distinct w.account_id)),
      'same_number|' || v.kind || '|' || upper(v.reference) || '|' || v.account_id
    from verification v join verification w on w.kind = v.kind and upper(w.reference) = upper(v.reference) and w.account_id <> v.account_id
    where v.reference is not null and v.result in ('pending', 'passed') and v.created_at > now() - interval '2 days'
    group by v.account_id, v.kind, upper(v.reference)
    limit ${BATCH}
    on conflict (fingerprint) do nothing`.execute(db);
  await sql`
    insert into fraud_signal (kind, account_id, details, fingerprint)
    select 'same_paper', d.account_id, jsonb_build_object('others', array_agg(distinct e.account_id)),
      'same_paper|' || encode(d.content_hash, 'hex') || '|' || d.account_id
    from document d join document e on e.content_hash = d.content_hash and e.account_id <> d.account_id and e.kind <> 'chat'
    where d.kind <> 'chat' and d.state = 'ready' and d.created_at > now() - interval '2 days'
    group by d.account_id, d.content_hash
    limit ${BATCH}
    on conflict (fingerprint) do nothing`.execute(db);
}

/** Chats end one year after the last message, unless a report about them is open or recent. */
export async function deleteOldChats(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const { rows } = await sql<{ id: string }>`
      select c.id from conversation c
      where c.last_sequence > 0 and not is_held(c.buyer_id) and not is_held(c.seller_id)
        and not exists (select 1 from message m where m.conversation_id = c.id and m.sent_at > now() - interval '1 year')
        and exists (select 1 from message m where m.conversation_id = c.id)
        and not exists (
          select 1 from complaint r where r.conversation_id = c.id
            and (r.resolved_at is null or r.resolved_at > now() - interval '1 year')
        )
      limit ${BATCH}`.execute(trx);
    if (!rows.length) return;
    const ids = rows.map((row) => row.id);
    await sql`
      update document set delete_after = now()
      where kind = 'chat' and id::text in (select details ->> 'documentId' from message where conversation_id = any(${ids}::uuid[]) and kind = 'document')`.execute(
      trx,
    );
    await trx.deleteFrom("message").where("conversationId", "in", ids).execute();
  });
}

/** Middle asking price for each place and kind this month. A property counts once, whoever sells it. The website hides months with few records. */
export async function measurePrices(db: Db): Promise<void> {
  await sql`
    insert into locality_price (locality_id, month, type, intent, record_count, median_paise_per_sqft)
    select r.locality_id, date_trunc('month', now() at time zone 'Asia/Kolkata')::date, r.type, r.intent, count(*),
      greatest(1, round(percentile_cont(0.5) within group (order by r.rate)))::bigint
    from (
      select p.locality_id, p.type, o.intent, avg(o.price_paise / p.area_sqft) as rate
      from offer o join property p on p.id = o.property_id
      where o.status = 'live' and p.type <> 'project'
      group by p.id, o.intent
    ) r
    group by r.locality_id, r.type, r.intent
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
  raiseDuties,
  tellIncidentPeople,
  remindVisits,
  sendSearchAlerts,
  sendNotices,
  reviewAvailability,
  endOldChecks,
  refundBrokenPromises,
  checkFilesAgain,
  listDeletions,
  warnOnCall,
];
const EVERY_HOUR = [deleteOldChats, deleteOldData, measurePrices, findSignals, publishTrustReport];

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
