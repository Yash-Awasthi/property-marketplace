import { readFileSync } from "node:fs";
import { createServer as createHttp, type Server as HttpServer, type IncomingMessage } from "node:http";
import { type AddressInfo, createServer, type Server } from "node:net";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import * as clock from "../src/clock.ts";
import { encrypt, keyedHash } from "../src/crypto.ts";
import { readSettings } from "../src/env.ts";
import { notify, type Topic } from "../src/notify.ts";
import { deliver } from "../src/senders.ts";
import { lastText } from "../src/sms.ts";
import { smsNeeded } from "../src/sms-kinds.ts";
import { DIRECT, noticeText } from "../src/templates.ts";
import { startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

const open: (HttpServer | Server)[] = [];
afterEach(() => {
  for (const server of open.splice(0)) server.close();
  vi.unstubAllEnvs();
  vi.resetModules();
});
const listen = async (server: HttpServer | Server) => {
  open.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return (server.address() as AddressInfo).port;
};
async function withSettings(settings: Record<string, string>) {
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
  vi.resetModules();
  return import("../src/sms.ts");
}

async function provider(status = 200) {
  const got: { headers: IncomingMessage["headers"]; body: string }[] = [];
  const port = await listen(
    createHttp(async (request, response) => {
      let body = "";
      for await (const chunk of request) body += chunk;
      got.push({ headers: request.headers, body });
      response.writeHead(status).end("{}");
    }),
  );
  return { got, url: `http://127.0.0.1:${port}/send` };
}

test("a text goes out in the provider's own shape", async () => {
  const { got, url } = await provider();
  const { sendText } = await withSettings({
    SMS_PROVIDER: "http",
    SMS_URL: url,
    SMS_HEADERS: '{"authorization":"Key test"}',
    SMS_BODY: '{"mobile":"{to}","message":"{text}","dlt":"{template}","sender":"NAKSHA"}',
    SMS_TEMPLATES: '{"sign_in_code":"1107"}',
  });
  await sendText("+919000000001", 'Code "123456" {to}', "sign_in_code");
  // A text without a registered template is never sent, and never counted as sent.
  await expect(sendText("+919000000001", "Hello", "new_message")).rejects.toThrow("not_set_up");
  await expect(sendText("+919000000001", "Code", "sign_in_code", "hi")).rejects.toThrow("not_set_up");
  expect(got).toHaveLength(1);
  expect(got[0]!.headers.authorization).toBe("Key test");
  expect(JSON.parse(got[0]!.body)).toEqual({
    mobile: "+919000000001",
    message: 'Code "123456" {to}',
    dlt: "1107",
    sender: "NAKSHA",
  });
});

test("a code goes by WhatsApp, and by SMS when that fails or is asked for", async () => {
  const cloud = await provider();
  const sms = await provider();
  const settings = {
    WHATSAPP_PROVIDER: "cloud",
    WHATSAPP_URL: cloud.url,
    WHATSAPP_TOKEN: "token",
    WHATSAPP_TEMPLATE: "sign_in",
    SMS_PROVIDER: "http",
    SMS_URL: sms.url,
    SMS_TEMPLATES: '{"sign_in_code":"1107"}',
  };
  const ways = await withSettings(settings);
  const send = (to: string, by?: "sms") => ways.sendCodeText(to, "123456 is your code", "123456", "en", by);
  expect(await send("+919000000001")).toBe("whatsapp");
  expect(ways.smsToo("+919000000001", "whatsapp")).toBe(true);
  expect(cloud.got[0]!.headers.authorization).toBe("Bearer token");
  const given = [{ type: "text", text: "123456" }];
  expect(JSON.parse(cloud.got[0]!.body)).toMatchObject({
    to: "919000000001",
    template: {
      name: "sign_in",
      language: { code: "en" },
      components: [
        { type: "body", parameters: given },
        { type: "button", parameters: given },
      ],
    },
  });
  expect(await send("+919000000001", "sms")).toBe("sms");
  expect([cloud.got.length, sms.got.length]).toEqual([1, 1]);

  // A number abroad has no way but WhatsApp, and its notices go by email.
  expect(await send("+447700900123", "sms")).toBe("whatsapp");
  expect(ways.smsToo("+447700900123", "whatsapp")).toBe(false);
  expect(await ways.deliverText("+447700900123", "Hello", "sign_in_code")).toBe("not_set_up");
  const { contact } = await import("../src/modules/identity/shared.ts");
  expect(contact.parse("+44 7700 900123")).toEqual({ kind: "phone", value: "+447700900123" });
  expect(contact.parse("0091 90000 00001").value).toBe("+919000000001");
  expect(contact.safeParse("7700900").success).toBe(false);

  const away = await provider(500);
  const second = await withSettings({ ...settings, WHATSAPP_URL: away.url });
  expect(await second.sendCodeText("+919000000001", "Code", "123456", "en")).toBe("sms");
  await expect(second.sendCodeText("+447700900123", "Code", "123456", "en")).rejects.toThrow("500");
});

test("a code by SMS names the site for the phone only where the longer text is registered", async () => {
  const phone = "+919000000001";
  const plain = await withSettings({ SMS_PROVIDER: "inbox" });
  expect(await plain.sendCodeText(phone, "123456 is your code.", "123456", "en")).toBe("sms");
  expect(plain.lastText(phone)).toBe("123456 is your code.");
  const named = await withSettings({ SMS_PROVIDER: "inbox", EMAIL_PROVIDER: "inbox", SMS_CODE_LINE: "on" });
  await named.sendCodeText(phone, "123456 is your code.", "123456", "en");
  // The last line, without a port and with nothing behind the code, or no phone reads it.
  expect(named.lastText(phone)).toBe("123456 is your code.\n@localhost #123456");
  await named.sendCodeText("person@example.com", "123456 is your code.", "123456", "en");
  expect(named.lastText("person@example.com")).toBe("123456 is your code.");
  const { smsTexts } = await import("../src/sms-texts.ts");
  const codes = smsTexts([]).filter(([name]) => name.startsWith("sign_in_code"));
  expect(codes).toHaveLength(2);
  for (const [, text] of codes) expect(text.endsWith("\n@localhost #{#var#}")).toBe(true);
});

test("a form is sent when the provider wants one, and a refusal is an error", async () => {
  const { got, url } = await provider(500);
  const { sendText } = await withSettings({
    SMS_PROVIDER: "http",
    SMS_URL: url,
    SMS_FORMAT: "form",
    SMS_TEMPLATES: '{"sign_in_code":"1107"}',
  });
  await expect(sendText("+919000000001", "a&b", "sign_in_code")).rejects.toThrow("failed");
  expect(new URLSearchParams(got[0]!.body).get("text")).toBe("a&b");
});

test("mail goes through any SMTP server", async () => {
  let mail = "";
  const port = await listen(
    createServer((socket) => {
      let inData = false;
      socket.on("error", () => {});
      socket.write("220 test\r\n");
      socket.on("data", (chunk) => {
        const text = chunk.toString();
        if (inData) {
          mail += text;
          if (mail.endsWith("\r\n.\r\n")) {
            inData = false;
            socket.write("250 kept\r\n");
          }
          return;
        }
        for (const line of text.split("\r\n").filter(Boolean)) {
          if (line.startsWith("DATA")) {
            inData = true;
            socket.write("354 go\r\n");
          } else if (line.startsWith("QUIT")) socket.end("221 bye\r\n");
          else socket.write("250 ok\r\n");
        }
      });
    }),
  );
  const { sendText } = await withSettings({
    EMAIL_PROVIDER: "smtp",
    SMTP_URL: `smtp://127.0.0.1:${port}?ignoreTLS=true`,
    EMAIL_FROM: "Naksha <no-reply@example.test>",
  });
  await sendText("buyer@example.test", "123456 is your sign-in code. It lasts 5 minutes.", "sign_in_code");
  expect(mail).toContain("To: buyer@example.test");
  expect(mail).toContain("From: Naksha <no-reply@example.test>");
  expect(mail).toContain("It lasts 5 minutes.");
});

test("a closed channel is known and sends nothing", async () => {
  const { canReach, sendText, lastText } = await withSettings({ SMS_PROVIDER: "off" });
  expect(canReach("+919000000001")).toBe(false);
  expect(canReach("a@b.in")).toBe(true);
  await expect(sendText("+919000000001", "x", "sign_in_code")).rejects.toThrow("not_set_up");
  expect(lastText("+919000000001")).toBeUndefined();
});

test("a supplier that answers too late has not taken the message", { timeout: 20_000 }, async () => {
  const port = await listen(createHttp(() => {}));
  const { deliverText } = await withSettings({
    SMS_PROVIDER: "http",
    SMS_URL: `http://127.0.0.1:${port}/send`,
    SMS_TEMPLATES: '{"visit_soon":"1"}',
  });
  expect(await deliverText("+919000000001", "x", "visit_soon")).toBe("failed");
  open.at(-1)!.unref();
  (open.at(-1) as HttpServer).closeAllConnections();
});

test("Hindi has its own template, and a kind moved to email takes no SMS", async () => {
  const { got, url } = await provider();
  const { deliverText } = await withSettings({
    SMS_PROVIDER: "http",
    SMS_URL: url,
    SMS_TEMPLATES: '{"visit_soon":"1","visit_soon_hi":"2","offer_paused":"3"}',
    SMS_BY_EMAIL: "offer_paused",
  });
  expect(await deliverText("+919000000001", "x", "visit_soon", "hi")).toBe("sent");
  expect(JSON.parse(got[0]!.body).template).toBe("2");
  expect(await deliverText("+919000000001", "x", "offer_paused")).toBe("not_set_up");
  expect(got).toHaveLength(1);
});

const example = readFileSync(join(import.meta.dirname, "../../../deploy/site.env.example"), "utf8");
const production = {
  ...parseEnv(example),
  HASH_KEY: "a".repeat(64),
  DATA_KEY: "b".repeat(64),
  BACKUP_PUBLIC_KEY: "x",
  METRICS_TOKEN: "m".repeat(24),
  TURN_SECRET: "t".repeat(16),
  MAP_KEY: "k",
  REFRESH_SECRET: "r".repeat(24),
  EDGE_PURGE_SECRET: "e".repeat(24),
  STORE_PUBLIC_KEY_ID: "1",
  STORE_PUBLIC_SECRET: "a",
  STORE_PRIVATE_KEY_ID: "2",
  STORE_PRIVATE_SECRET: "b",
  SMS_PROVIDER: "http",
  SMS_URL: "https://sms.example/send",
};
const templates = (names: string[]) => JSON.stringify(Object.fromEntries(names.map((name) => [name, "1"])));

test("production does not start while an SMS has no template, and names each one", () => {
  const needed = smsNeeded([], "oncall@example.in");
  expect(() => readSettings(production)).toThrow(`SMS_TEMPLATES: templates for ${needed.join(", ")}`);
  const allButOne = templates(needed.filter((name) => name !== "visit_soon_hi"));
  expect(() => readSettings({ ...production, SMS_TEMPLATES: allButOne })).toThrow(/templates for visit_soon_hi$/);
  expect(() => readSettings({ ...production, SMS_TEMPLATES: templates(needed) })).not.toThrow();
  const fewer = templates(smsNeeded(["visit_soon"], "oncall@example.in"));
  expect(() => readSettings({ ...production, SMS_TEMPLATES: fewer, SMS_BY_EMAIL: "visit_soon" })).not.toThrow();
});

test("the example settings list every template name", () => {
  const listed = JSON.parse(/^# SMS_TEMPLATES=(.*)$/m.exec(example)![1]!);
  expect(Object.keys(listed).sort()).toEqual(smsNeeded([], "+919000000001").sort());
});

test("browser notices need both keys", () => {
  const settings = readSettings({ NODE_ENV: "development", PUSH_PUBLIC_KEY: "x" });
  expect(settings.PUSH_PUBLIC_KEY).toBeUndefined();
});

let t: Test;
let make: ReturnType<typeof maker>;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

type Has = "phone" | "email" | "both";
async function personWith(has: Has) {
  const person = await t.signIn("Reachable");
  const email = `${person.id}@example.test`;
  if (has !== "phone") {
    await t.owner.query("update account set email_hash = $2, email_encrypted = $3 where id = $1", [
      person.id,
      keyedHash(email),
      encrypt(email),
    ]);
  }
  if (has === "email") {
    await t.owner.query("update account set phone_hash = null, phone_encrypted = null where id = $1", [person.id]);
  }
  return { ...person, email };
}

/** Saves the notice and hands over each of its rows that leaves by SMS or email. */
async function tell(accountId: string, topic: Topic, template: string) {
  const session = await t.owner.query("select id from session where account_id = $1 limit 1", [accountId]);
  const dedupe = template === "new_sign_in" ? session.rows[0].id : template;
  await make.worker.transaction().execute((trx) => notify(trx, accountId, topic, template, dedupe));
  const { rows } = await t.owner.query(
    "select channel from notification where account_id = $1 and template = $2 and channel in ('sms', 'email')",
    [accountId, template],
  );
  const results: string[] = [];
  for (const { channel } of rows)
    results.push(await deliver(make.worker, { accountId, channel, topic: TOPIC_OF[template]!, template }));
  return results.sort();
}

const TOPIC_OF: Record<string, Topic> = {
  enquiry_first: "messages",
  availability_ask: "offers",
  offer_paused: "offers",
  visit_proposed: "visits",
  visit_confirmed: "visits",
  visit_cancelled: "visits",
  visit_soon: "visits",
  legal_order: "security",
  complaint_received: "complaints",
};

test.each([...DIRECT])("%s reaches a phone, an email address, or one of both", async (template) => {
  const topic = TOPIC_OF[template]!;
  const text = noticeText(template, "en");
  for (const has of ["phone", "email", "both"] as const) {
    const person = await personWith(has);
    const results = await tell(person.id, topic, template);
    // A legal order is a security notice: it goes both ways when the person has both.
    const both = template === "legal_order";
    expect(results.filter((result) => result === "sent")).toHaveLength(both && has === "both" ? 2 : 1);
    expect(lastText(person.phone) === text).toBe(has !== "email");
    expect(lastText(person.email) === text).toBe(has === "email" || (both && has === "both"));
  }
});

test("a sign-in notice goes by email first, and by SMS to a person without one", async () => {
  for (const has of ["phone", "email", "both"] as const) {
    const person = await personWith(has);
    expect(await tell(person.id, "security", "new_sign_in")).toEqual(["sent"]);
    const text = noticeText("new_sign_in", "en");
    expect(lastText(person.phone) === text).toBe(has === "phone");
    expect(lastText(person.email) === text).toBe(has !== "phone");
  }
});

test("when the text messages of the day are used up, a notice goes by email or waits", async () => {
  const day = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  await t.owner.query(
    `insert into rate_limit (bucket, hits, resets_at) values ($1, 100000, now() + interval '1 day')
     on conflict (bucket) do update set hits = 100000`,
    [`sms:notice:${day}`],
  );
  for (const [has, result] of [
    ["both", "sent"],
    ["phone", "no_room"],
  ] as const) {
    const { id } = await personWith(has);
    await make.worker.transaction().execute((trx) => notify(trx, id, "visits", "visit_say", "used-up"));
    const notice = { accountId: id, channel: "sms", topic: "visits", template: "visit_say" };
    expect(await deliver(make.worker, notice)).toBe(result);
  }
  await t.owner.query("delete from rate_limit where bucket like 'sms:%'");
});

test("a sign-in notice is made for each browser the account does not know", async () => {
  const person = await t.signIn("Two browsers");
  const again = async (visitor: ReturnType<typeof t.client>) => {
    await t.owner.query("delete from rate_limit");
    await visitor.post("/auth/codes", { contact: person.phone });
    const body = { contact: person.phone, code: t.codeFor(person.phone) };
    await visitor.post("/auth/sessions", body);
    const { rows } = await t.owner.query(
      "select count(distinct dedupe_key)::int as notices from notification where account_id = $1 and template = 'new_sign_in'",
      [person.id],
    );
    return rows[0].notices;
  };
  const [one, two] = [t.client(), t.client()];
  // A second browser of the same kind describes itself alike and is announced all the same.
  expect(await again(one)).toBe(1);
  expect(await again(two)).toBe(2);
  expect(await again(one)).toBe(2);
});

test("no browser notice goes to an account that is banned or deleted", async () => {
  const person = await t.signIn("Gone");
  const notice = { accountId: person.id, channel: "browser", topic: "messages", template: "new_message" };
  // This run has no keys for browser notices, so whoever is reached gets this far.
  expect(await deliver(make.worker, notice)).toBe("not_set_up");
  for (const status of ["suspended", "deleted"]) {
    await t.owner.query("update account set status = $2 where id = $1", [person.id, status]);
    expect(await deliver(make.worker, notice)).toBe("no_address");
  }
});

test("the notice language comes first, and a channel turned off stays off", async () => {
  const person = await personWith("both");
  await t.owner.query("update account set notice_language = 'hi' where id = $1", [person.id]);
  await t.owner.query(
    "insert into notification_choice (account_id, topic, channel, enabled) values ($1, 'offers', 'sms', false)",
    [person.id],
  );
  expect(await tell(person.id, "offers", "offer_paused")).toEqual(["sent"]);
  expect(lastText(person.email)).toBe(noticeText("offer_paused", "hi"));
});

test("a notice that cannot go out is not marked as sent", async () => {
  const person = await personWith("phone");
  // No quiet hours, or the notice waits for the morning when the test runs at night.
  await t.owner.query("update account set quiet_from = 0, quiet_to = 0 where id = $1", [person.id]);
  await t.owner.query(
    "insert into notification (account_id, dedupe_key, channel, template, topic) values ($1, 'none', 'email', 'new_message', 'messages')",
    [person.id],
  );
  await clock.sendNotices(make.worker);
  const { rows } = await t.owner.query(
    "select result, sent_at from notification where account_id = $1 and dedupe_key = 'none'",
    [person.id],
  );
  expect(rows).toEqual([{ result: "no_address", sent_at: null }]);
});
