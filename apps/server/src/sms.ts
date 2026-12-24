import { createTransport } from "nodemailer";
import { env } from "./env.ts";

/** Development inbox, used while SMS_PROVIDER or EMAIL_PROVIDER is "inbox". */
const inbox: { to: string; text: string }[] = [];
export const lastText = (to: string) => inbox.findLast((message) => message.to === to)?.text;

const providerFor = (to: string) => (to.includes("@") ? env.EMAIL_PROVIDER : env.SMS_PROVIDER);
/** A closed channel is known before anyone waits for a message that never comes. */
export const canReach = (to: string) => providerFor(to) !== "off";

const mail = env.SMTP_URL
  ? createTransport(env.SMTP_URL, { from: env.EMAIL_FROM, disableFileAccess: true, disableUrlAccess: true })
  : null;

async function sendSms(to: string, text: string, kind: string) {
  const template = env.SMS_TEMPLATES[kind];
  // Indian networks drop a text without a registered template, so it is not worth paying for.
  if (!template) return;
  const values: Record<string, string> = { to, text, template };
  const body = Object.fromEntries(
    Object.entries(env.SMS_BODY).map(([name, shape]) => [
      name,
      shape.replace(/\{(to|text|template)\}/g, (_, part: string) => values[part]!),
    ]),
  );
  const form = env.SMS_FORMAT === "form";
  const reply = await fetch(env.SMS_URL!, {
    method: "POST",
    headers: {
      "content-type": form ? "application/x-www-form-urlencoded" : "application/json",
      ...env.SMS_HEADERS,
    },
    body: form ? new URLSearchParams(body).toString() : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
  });
  await reply.body?.cancel();
  if (!reply.ok) throw new Error(`The SMS provider answered ${reply.status}`);
}

/** Sends to a mobile number or an email address. `kind` names the message, for its registered template. */
export async function sendText(to: string, text: string, kind: string): Promise<void> {
  const provider = providerFor(to);
  if (provider === "off") return;
  if (provider === "inbox") {
    inbox.push({ to, text });
    if (inbox.length > 200) inbox.shift();
    if (env.NODE_ENV !== "test") console.log(`[development inbox] ${to}: ${text}`);
  } else if (provider === "http") {
    await sendSms(to, text, kind);
  } else {
    await mail!.sendMail({ to, subject: `${env.SITE_NAME}: ${text.split(/[.।]/)[0]!.slice(0, 80)}`, text });
  }
}
