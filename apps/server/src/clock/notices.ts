import { type Db, now, sql } from "../db.ts";
import { type Delivery, deliver } from "../senders.ts";
import { settings } from "../settings.ts";
import { BATCH } from "./shared.ts";

const { atOnce, retryMinutes } = settings.sending;
/** Longer than any supplier may take, so a claim that has ended belongs to a worker that is gone. */
const CLAIM_MINUTES = 5;

interface Notice {
  id: string;
  accountId: string;
  channel: string;
  topic: string;
  template: string;
  attempts: number;
}

/** SMS and email wait for the morning, except security, legal matters and a visit in the next two hours. */
const MAY_GO = sql`(
  n.channel = 'browser' or n.topic in ('security', 'complaints') or a.quiet_from = a.quiet_to
  or not case when a.quiet_from < a.quiet_to
    then extract(hour from now() at time zone 'Asia/Kolkata') >= a.quiet_from and extract(hour from now() at time zone 'Asia/Kolkata') < a.quiet_to
    else extract(hour from now() at time zone 'Asia/Kolkata') >= a.quiet_from or extract(hour from now() at time zone 'Asia/Kolkata') < a.quiet_to end
  or (n.topic = 'visits' and exists (
    select 1 from visit v where v.conversation_id::text = n.data ->> 'conversationId' and v.status = 'confirmed'
      and v.starts_at between now() and now() + interval '2 hours')))`;

async function claim(db: Db, channel: string): Promise<Notice[]> {
  const { rows } = await sql<Notice>`
    update notification set claimed_until = now() + make_interval(mins => ${CLAIM_MINUTES})
    where id in (
      select n.id from notification n join account a on a.id = n.account_id
      where n.channel = ${channel} and n.sent_at is null and n.result is null and n.handed_over_at is null
        and coalesce(n.next_try_at, n.created_at) <= now() and coalesce(n.claimed_until, '-infinity') < now()
        and ${MAY_GO}
      order by coalesce(n.next_try_at, n.created_at) limit ${atOnce} for update of n skip locked
    ) returning id, account_id, channel, topic, template, attempts`.execute(db);
  return rows;
}

const save = (db: Db, id: string, values: Record<string, unknown>) =>
  db
    .updateTable("notification")
    .set({ claimedUntil: null, ...values })
    .where("id", "=", id)
    .execute();

async function send(db: Db, notice: Notice): Promise<void> {
  // Saved before the call. If this worker dies now, nobody can know whether the message left.
  await db.updateTable("notification").set({ handedOverAt: now }).where("id", "=", notice.id).execute();
  const result: Delivery = await deliver(db, notice).catch((error) => {
    console.error("notice not sent", notice.id, (error as Error).message);
    return "failed" as const;
  });
  if (result === "sent") return void (await save(db, notice.id, { result, sentAt: now }));
  // The total of a day starts again at midnight in India.
  if (result === "no_room") {
    const morning = sql`(date_trunc('day', now() at time zone 'Asia/Kolkata') + interval '32 hours') at time zone 'Asia/Kolkata'`;
    return void (await save(db, notice.id, { handedOverAt: null, nextTryAt: morning }));
  }
  if (result !== "failed") return void (await save(db, notice.id, { result, handedOverAt: null }));
  const wait = retryMinutes[notice.attempts];
  await save(db, notice.id, {
    handedOverAt: null,
    attempts: notice.attempts + 1,
    result: wait === undefined ? "given_up" : null,
    nextTryAt: sql`now() + make_interval(mins => ${wait ?? 0})`,
  });
}

/** Names what can no longer be sent, so that it is counted and not lost in silence. */
async function settleOld(db: Db): Promise<void> {
  await sql`
    update notification set result = 'uncertain', claimed_until = null
    where sent_at is null and result is null and handed_over_at is not null and claimed_until < now()`.execute(db);
  await sql`
    update notification set result = 'given_up', next_try_at = now(), claimed_until = null
    where channel <> 'site' and sent_at is null and result is null and handed_over_at is null
      and coalesce(claimed_until, '-infinity') < now()
      and (attempts > ${retryMinutes.length}
        or coalesce(next_try_at, created_at) < now() - case when topic in ('security', 'complaints') then interval '7 days' else interval '1 day' end)`.execute(
    db,
  );
}

async function sendChannel(db: Db, channel: string): Promise<number> {
  let sent = 0;
  while (sent < BATCH) {
    const group = await claim(db, channel);
    if (!group.length) break;
    await Promise.all(group.map((notice) => send(db, notice)));
    sent += group.length;
  }
  return sent;
}

/** Sends waiting notices that leave the site. A slow supplier holds up its own channel only. */
export async function sendNotices(db: Db): Promise<number> {
  await settleOld(db);
  const counts = await Promise.all(["browser", "email", "sms"].map((channel) => sendChannel(db, channel)));
  return counts.reduce((sum, count) => sum + count, 0);
}
