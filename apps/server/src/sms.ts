import { createTransport } from "nodemailer";
import { env } from "./env.ts";
import { templateName } from "./sms-kinds.ts";

/** Only "sent" means that a supplier took the message. */
/** "no_room": the text messages of today are used up, so it waits for tomorrow. */
export type Delivery = "sent" | "no_address" | "not_set_up" | "no_room" | "failed";

/** Development inbox, used while SMS_PROVIDER or EMAIL_PROVIDER is "inbox". */
const inbox: { to: string; text: string }[] = [];
export const lastText = (to: string) => inbox.findLast((message) => message.to === to)?.text;

const providerFor = (to: string) => (to.includes("@") ? env.EMAIL_PROVIDER : env.SMS_PROVIDER);
/** Our SMS sender is registered in India only. */
const abroad = (to: string) => !to.includes("@") && !to.startsWith("+91");
export const codesByWhatsApp = env.WHATSAPP_PROVIDER !== "off";
/** By SMS or email. */
const byText = (to: string) => providerFor(to) !== "off" && !abroad(to);
/** A closed channel is known before anyone waits for a message that never comes. */
export const canReach = (to: string) => byText(to) || (!to.includes("@") && codesByWhatsApp);

/** A phone reads the last line, and offers the code on the site named there and nowhere else. */
export const codeSms = (text: string, code: string) =>
  env.SMS_CODE_LINE === "on" ? `${text}\n@${new URL(env.SITE_URL).hostname} #${code}` : text;

const WAIT = 10_000;
const mail = env.SMTP_URL
  ? createTransport(
      { url: env.SMTP_URL, connectionTimeout: WAIT, greetingTimeout: WAIT, socketTimeout: WAIT },
      { from: env.EMAIL_FROM, disableFileAccess: true, disableUrlAccess: true },
    )
  : null;

async function sendSms(to: string, text: string, template: string) {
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
    signal: AbortSignal.timeout(WAIT),
    redirect: "error",
  });
  await reply.body?.cancel();
  if (!reply.ok) throw new Error(`The SMS provider answered ${reply.status}`);
}

/** Sends to a mobile number or an email address. `kind` names the message, for its registered template. */
export async function deliverText(to: string, text: string, kind: string, language = "en"): Promise<Delivery> {
  const provider = providerFor(to);
  const byPhone = !to.includes("@");
  if (!byText(to) || (byPhone && env.SMS_BY_EMAIL.includes(kind))) return "not_set_up";
  try {
    if (provider === "inbox") {
      inbox.push({ to, text });
      if (inbox.length > 200) inbox.shift();
      if (env.NODE_ENV !== "test") console.log(`[development inbox] ${to}: ${text}`);
    } else if (provider === "http") {
      // Indian networks drop a text without a registered template, so it is not worth paying for.
      const template = env.SMS_TEMPLATES[templateName(kind, language)];
      if (!template) return "not_set_up";
      await sendSms(to, text, template);
    } else {
      await mail!.sendMail({ to, subject: `${env.SITE_NAME}: ${text.split(/[.।]/)[0]!.slice(0, 80)}`, text });
    }
  } catch (error) {
    // A supplier may repeat the address in its answer.
    console.error("message not sent", kind, (error as Error).message.replaceAll(to, "(address)"));
    return "failed";
  }
  return "sent";
}

/** A sign-in code. The code stands alone, because Meta writes the words around it. */
async function sendWhatsApp(to: string, text: string, code: string, language: string): Promise<string | null> {
  if (env.WHATSAPP_PROVIDER === "inbox") {
    inbox.push({ to, text });
    return null;
  }
  const given = [{ type: "text", text: code }];
  const reply = await fetch(env.WHATSAPP_URL!, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${env.WHATSAPP_TOKEN}` },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: to.slice(1),
      type: "template",
      template: {
        name: env.WHATSAPP_TEMPLATE,
        language: { code: language },
        components: [
          { type: "body", parameters: given },
          { type: "button", sub_type: "url", index: "0", parameters: given },
        ],
      },
    }),
    signal: AbortSignal.timeout(WAIT),
    redirect: "error",
  });
  if (!reply.ok) {
    await reply.body?.cancel();
    throw new Error(`WhatsApp answered ${reply.status}`);
  }
  const said = (await reply.json().catch(() => null)) as { messages?: { id?: unknown }[] } | null;
  const id = said?.messages?.[0]?.id;
  return typeof id === "string" ? id : null;
}

export type CodeWay = "whatsapp" | "sms" | "email";
/**
 * Sends a code and says which way it went. That WhatsApp took it does not mean that the person has WhatsApp,
 * so the page offers an SMS after a while (`by`).
 */
export async function sendCodeText(
  to: string,
  text: string,
  code: string,
  language: string,
  by?: "sms",
  /** Called with the number that WhatsApp gave the message. */
  took?: (messageId: string) => void,
): Promise<CodeWay> {
  if (!to.includes("@") && codesByWhatsApp && !(by === "sms" && byText(to))) {
    try {
      const messageId = await sendWhatsApp(to, text, code, language);
      if (messageId) took?.(messageId);
      return "whatsapp";
    } catch (error) {
      console.error("code not sent by WhatsApp", (error as Error).message.replaceAll(to.slice(1), "(number)"));
      if (!byText(to)) throw error;
    }
  }
  const byEmail = to.includes("@");
  await sendText(to, byEmail ? text : codeSms(text, code), "sign_in_code", language);
  return byEmail ? "email" : "sms";
}

/** Whether a second try by SMS makes sense after this way. */
export const smsToo = (to: string, way: CodeWay) => way === "whatsapp" && byText(to);

/** The same, for callers that only ask whether it left: it throws unless a supplier took the message. */
export async function sendText(to: string, text: string, kind: string, language?: string): Promise<void> {
  const result = await deliverText(to, text, kind, language);
  if (result !== "sent") throw new Error(`message not sent: ${result}`);
}
