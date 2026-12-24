import { createServer as createHttp, type Server as HttpServer, type IncomingMessage } from "node:http";
import { type AddressInfo, createServer, type Server } from "node:net";
import { afterEach, expect, test, vi } from "vitest";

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
  // A text without a registered template is never sent.
  await sendText("+919000000001", "Hello", "new_message");
  expect(got).toHaveLength(1);
  expect(got[0]!.headers.authorization).toBe("Key test");
  expect(JSON.parse(got[0]!.body)).toEqual({
    mobile: "+919000000001",
    message: 'Code "123456" {to}',
    dlt: "1107",
    sender: "NAKSHA",
  });
});

test("a form is sent when the provider wants one, and a refusal is an error", async () => {
  const { got, url } = await provider(500);
  const { sendText } = await withSettings({
    SMS_PROVIDER: "http",
    SMS_URL: url,
    SMS_FORMAT: "form",
    SMS_TEMPLATES: '{"sign_in_code":"1107"}',
  });
  await expect(sendText("+919000000001", "a&b", "sign_in_code")).rejects.toThrow("500");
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
  await sendText("+919000000001", "x", "sign_in_code");
  expect(lastText("+919000000001")).toBeUndefined();
});
