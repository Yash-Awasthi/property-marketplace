import * as webpush from "web-push";
import { asSystem } from "./acting.ts";
import { decrypt } from "./crypto.ts";
import { type Db, now, sql } from "./db.ts";
import { env } from "./env.ts";
import { countSms } from "./limits.ts";
import { DEFAULT_CHANNELS, oneMessage, type Topic } from "./notify.ts";
import { type Delivery, deliverText } from "./sms.ts";
import { noticeText } from "./templates.ts";

export type { Delivery };

type Notice = {
  accountId: string;
  channel: string;
  topic: string;
  template: string;
  data?: { conversationId?: string } | null;
};

const pushReady = Boolean(env.PUSH_PUBLIC_KEY && env.PUSH_PRIVATE_KEY);
if (pushReady) {
  webpush.setVapidDetails(
    env.SITE_URL.startsWith("https") ? env.SITE_URL : "https://localhost",
    env.PUSH_PUBLIC_KEY!,
    env.PUSH_PRIVATE_KEY!,
  );
}

async function push(
  db: Db,
  accountId: string,
  /** A later message with the same tag takes the place of this one. */
  message: { text: string; url: string; tag?: string },
  seconds = 86_400,
): Promise<Delivery> {
  if (!pushReady) return "not_set_up";
  const targets = await db
    .selectFrom("pushSubscription")
    .innerJoin("session", "session.id", "pushSubscription.sessionId")
    .where("pushSubscription.accountId", "=", accountId)
    .where("session.accountId", "=", accountId)
    .where("session.revokedAt", "is", null)
    .where("session.expiresAt", ">", now)
    .select(["pushSubscription.endpoint", "pushSubscription.keys"])
    .execute();
  let result: Delivery = "no_address";
  for (const { endpoint, keys } of targets) {
    try {
      await webpush.sendNotification(
        { endpoint, keys: keys as { p256dh: string; auth: string } },
        JSON.stringify({ title: env.SITE_NAME, ...message }),
        { TTL: seconds, timeout: 10_000, ...(seconds < 60 && { urgency: "high" as const }) },
      );
      result = "sent";
    } catch (error) {
      const { statusCode, name } = error as { statusCode?: number; name: string };
      // The person removed the permission or the browser is gone.
      if (statusCode === 404 || statusCode === 410) {
        await db.deleteFrom("pushSubscription").where("endpoint", "=", endpoint).execute();
      } else {
        // One broken subscription must not keep the message from the other browsers.
        console.error("browser notice not sent", statusCode ?? name);
        if (result !== "sent") result = "failed";
      }
    }
  }
  return result;
}

/** A ringing notice and the missed call that follows it share one place in the browser. */
const callTag = (conversationId: string) => `call-${conversationId}`;
const chatPath = (language: string, conversationId: string) => `/${language}/account/messages/${conversationId}`;
/** As long as a call rings. */
const RING_SECONDS = 45;

const KINDS: Record<string, [en: string, hi: string]> = {
  flat: ["flat", "फ़्लैट"],
  home: ["house", "घर"],
  plot: ["plot", "प्लॉट"],
  farmland: ["farmland", "खेत"],
  commercial_unit: ["commercial space", "दुकान या दफ़्तर"],
  pg: ["paying guest house", "पीजी"],
  building: ["building", "इमारत"],
  project: ["project", "प्रोजेक्ट"],
};

/**
 * Tells every browser of the person at once that a call rings, or with `missed` that it went unanswered. The
 * caller has passed the rule of quiet hours. Call it after the call is saved, as the caller, who may read the chat.
 */
export async function ringNotice(
  db: Db,
  call: { conversationId: string; from: string; missed?: boolean },
): Promise<void> {
  const { rows } = await sql<{
    to: string;
    name: string;
    language: string;
    type: string;
    nameEn: string;
    nameHi: string | null;
  }>`select a.id as to, f.display_name as name, coalesce(a.notice_language, a.language) as language,
      p.type, l.name_en, l.name_hi
    from conversation c
    join account a on a.id = case when c.buyer_id = ${call.from} then c.seller_id else c.buyer_id end
    join account f on f.id = ${call.from}
    join offer o on o.id = c.offer_id join property p on p.id = o.property_id join locality l on l.id = p.locality_id
    where c.id = ${call.conversationId}`.execute(db);
  const [row] = rows;
  if (!row) return;
  const hindi = row.language === "hi";
  const kind = KINDS[row.type]?.[hindi ? 1 : 0] ?? row.type;
  const text = call.missed
    ? noticeText("missed_call", row.language)
    : hindi
      ? `${row.name} का कॉल आ रहा है: ${row.nameHi ?? row.nameEn} में ${kind}`
      : `${row.name} is calling about the ${kind} in ${row.nameEn}`;
  const message = { text, url: chatPath(row.language, call.conversationId), tag: callTag(call.conversationId) };
  // The choices and browsers of the other person are hidden from the caller.
  await asSystem(async () => {
    const off = await db
      .selectFrom("notificationChoice")
      .where("accountId", "=", row.to)
      .where("topic", "=", "messages")
      .where("channel", "=", "browser")
      .where("enabled", "=", false)
      .select("channel")
      .executeTakeFirst();
    if (!off) await push(db, row.to, message, call.missed ? undefined : RING_SECONDS);
  });
}

/** May this notice use the other of SMS and email? Not if it has a row of its own or the person turned it off. */
async function mayUse(db: Db, notice: Notice, other: "sms" | "email", first: Delivery): Promise<boolean> {
  const single = oneMessage(notice.template);
  if (!single && !(other === "email" && ["not_set_up", "no_room"].includes(first))) return false;
  const row = await db
    .selectFrom("notification")
    .leftJoin("notificationChoice as choice", (join) =>
      join
        .onRef("choice.accountId", "=", "notification.accountId")
        .onRef("choice.topic", "=", "notification.topic")
        .on("choice.channel", "=", other),
    )
    .where("notification.accountId", "=", notice.accountId)
    .where("notification.template", "=", notice.template)
    .where("notification.channel", "=", notice.channel)
    .select(["notification.topic", "choice.enabled"])
    .orderBy("notification.createdAt", "desc")
    .limit(1)
    .executeTakeFirst();
  if (!row) return single;
  if (row.enabled !== null) return false;
  return single || !DEFAULT_CHANNELS[row.topic as Topic]?.includes(other);
}

/**
 * Hands one notice to its supplier, in the person's language for notices. Call it outside of a transaction
 * and save the answer.
 */
export async function deliver(db: Db, notice: Notice): Promise<Delivery> {
  const account = await db
    .selectFrom("account")
    .where("id", "=", notice.accountId)
    .select(["status", "phoneEncrypted", "emailEncrypted", "language", "noticeLanguage"])
    .executeTakeFirst();
  if (!account) return "no_address";
  const language = account.noticeLanguage ?? account.language;
  const text = noticeText(notice.template, language);
  // A banned person still has to hear of the ban and of the answer to their appeal.
  const reached =
    ["active", "restricted"].includes(account.status) ||
    (account.status === "suspended" && ["security", "complaints"].includes(notice.topic));
  if (!reached) return "no_address";
  if (notice.channel === "browser") {
    const chat = notice.template === "missed_call" ? notice.data?.conversationId : undefined;
    const to = chat ? { url: chatPath(language, chat), tag: callTag(chat) } : { url: `/${language}/account/notices` };
    return push(db, notice.accountId, { text, ...to });
  }

  // These notices have the same name as an SMS to a number, but other words.
  const apart = ["broker_request", "office_invited"].includes(notice.template);
  const kind = apart ? `${notice.template}_notice` : notice.template;
  const by = async (channel: "sms" | "email"): Promise<Delivery> => {
    const address = channel === "sms" ? account.phoneEncrypted : account.emailEncrypted;
    if (!address) return "no_address";
    const costs = channel === "sms" && env.SMS_PROVIDER !== "off" && !env.SMS_BY_EMAIL.includes(kind);
    if (costs && !(await countSms(db, "notice"))) return "no_room";
    return deliverText(decrypt(address), text, kind, language);
  };
  const channel = notice.channel === "sms" ? "sms" : "email";
  const other = channel === "sms" ? "email" : "sms";
  const result = await by(channel);
  if (result === "sent" || result === "failed" || !(await mayUse(db, notice, other, result))) return result;
  const second = await by(other);
  // A message that only waits is not given up for a way that leads nowhere.
  if (second === "no_address" || (result === "no_room" && second === "not_set_up")) return result;
  return second;
}
