import * as webpush from "web-push";
import { decrypt } from "./crypto.ts";
import type { Trx } from "./db.ts";
import { env } from "./env.ts";
import { sendText } from "./sms.ts";

if (env.PUSH_PUBLIC_KEY && env.PUSH_PRIVATE_KEY) {
  webpush.setVapidDetails(
    env.SITE_URL.startsWith("https") ? env.SITE_URL : "https://localhost",
    env.PUSH_PUBLIC_KEY,
    env.PUSH_PRIVATE_KEY,
  );
}

export async function sendOutside(
  trx: Trx,
  notice: { accountId: string; channel: string; template: string; text: string; url: string },
): Promise<void> {
  if (notice.channel === "browser") {
    if (!env.PUSH_PRIVATE_KEY) return;
    const targets = await trx
      .selectFrom("pushSubscription")
      .where("accountId", "=", notice.accountId)
      .select(["endpoint", "keys"])
      .execute();
    for (const { endpoint, keys } of targets) {
      try {
        await webpush.sendNotification(
          { endpoint, keys: keys as { p256dh: string; auth: string } },
          JSON.stringify({ text: notice.text, url: notice.url }),
          { TTL: 86_400, timeout: 10_000 },
        );
      } catch (error) {
        const { statusCode } = error as { statusCode?: number };
        // The person removed the permission or the browser is gone.
        if (statusCode === 404 || statusCode === 410) {
          await trx.deleteFrom("pushSubscription").where("endpoint", "=", endpoint).execute();
        } else throw error;
      }
    }
    return;
  }
  const account = await trx
    .selectFrom("account")
    .where("id", "=", notice.accountId)
    .where("status", "in", ["active", "restricted"])
    .select(["phoneEncrypted", "emailEncrypted"])
    .executeTakeFirst();
  const address = notice.channel === "sms" ? account?.phoneEncrypted : account?.emailEncrypted;
  if (address) await sendText(decrypt(address), notice.text, notice.template);
}
