import { createHmac } from "node:crypto";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { type Client, startTest, type Test } from "../help.ts";

const [SECRET, VERIFY] = ["the secret of the app", "a long word of our own"];
const sent = vi.hoisted(() => ({ by: "" }));
vi.mock("../../src/env.ts", async (original) => {
  const { env, ...rest } = await original<typeof import("../../src/env.ts")>();
  Object.assign(env, {
    WHATSAPP_PROVIDER: "cloud",
    WHATSAPP_URL: "https://whatsapp.test/messages",
    WHATSAPP_TOKEN: "token",
    WHATSAPP_TEMPLATE: "sign_in",
    WHATSAPP_APP_SECRET: "the secret of the app",
    WHATSAPP_VERIFY: "a long word of our own",
  });
  return { ...rest, env };
});

let t: Test;
let lastText: (to: string) => string | undefined;
let number = 0;
beforeAll(async () => {
  ({ lastText } = await import("../../src/sms.ts"));
  const real = fetch;
  vi.stubGlobal("fetch", async (...given: Parameters<typeof fetch>) => {
    const [asked, how] = given;
    if (!(asked instanceof Request ? asked.url : String(asked)).startsWith("https://whatsapp.test"))
      return real(...given);
    sent.by = String(JSON.parse(how!.body as string).template.components[0].parameters[0].text);
    return Response.json({ messages: [{ id: `wamid.${++number}` }] });
  });
  t = await startTest();
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await t.stop();
});

const news = (id: string, to: string, status = "failed") =>
  Buffer.from(
    JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id, status, recipient_id: to.slice(1) }] } }] }] }),
  );
const tell = (body: Buffer, secret = SECRET) =>
  t.client().post("/whatsapp/notices", body, {
    "content-type": "application/json",
    "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
  });
const ask = async (who: Pick<Client, "post">, phone: string) => {
  expect((await who.post("/auth/codes", { contact: phone })).body).toEqual({
    sent: true,
    by: "whatsapp",
    smsToo: true,
  });
  return { id: `wamid.${number}`, code: sent.by };
};
const codeIn = (phone: string) => /\d{6}/.exec(lastText(phone) ?? "")?.[0];

test("a number without WhatsApp gets another code by SMS, which works in the browser that asked", async () => {
  const phone = "+919811100001";
  const who = t.client();
  const { id, code } = await ask(who, phone);
  expect((await tell(news(id, phone), "another secret of an app")).status).toBe(404);
  await tell(news(id, phone, "delivered"));
  expect(lastText(phone)).toBeUndefined();
  expect((await tell(news(id, phone))).status).toBe(204);
  const second = codeIn(phone)!;
  expect(second).toMatch(/^\d{6}$/);
  // Told twice, it is sent once.
  await tell(news(id, phone));
  expect(codeIn(phone)).toBe(second);
  const enter = (given: string) =>
    who.post("/auth/sessions", { contact: phone, code: given, name: "Asks Twice", adult: true, language: "en" });
  if (second !== code) expect((await enter(code)).body.code).toBe("CODE_WRONG");
  expect((await enter(second)).body).toMatchObject({ id: expect.any(String) });
});

test("a late message about an older code changes nothing", async () => {
  const phone = "+919811100002";
  const first = await ask(t.client(), phone);
  await t.owner.query(
    "update sign_in_code set created_at = created_at - interval '1 minute', expires_at = expires_at - interval '1 minute' where message_id = $1",
    [first.id],
  );
  await ask(t.client(), phone);
  await tell(news(first.id, phone));
  expect(lastText(phone)).toBeUndefined();
});

test("Meta is answered only with the word that we agreed on", async () => {
  const look = (word: string) =>
    t
      .client()
      .get(
        `/whatsapp/notices?${new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": word, "hub.challenge": "12345" }).toString()}`,
      );
  expect((await look("wrong")).status).toBe(404);
  const right = await look(VERIFY);
  expect([right.status, String(right.body)]).toEqual([200, "12345"]);
});
