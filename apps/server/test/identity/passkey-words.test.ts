import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { env } from "../../src/env.ts";
import { startTest, type Test } from "../help.ts";

let t: Test;
beforeAll(async () => {
  t = await startTest();
});
afterAll(() => t.stop());

const given = (challenge: string) => ({
  id: randomBytes(16).toString("base64url"),
  response: {
    clientDataJSON: Buffer.from(JSON.stringify({ challenge })).toString("base64url"),
  },
});

test("a passkey that is not known here is named as such, and a wrong question is not", async () => {
  const visitor = t.client();
  const { body: question } = await visitor.post("/auth/passkey-sessions/new");
  expect(question.rpId).toBe(new URL(env.SITE_URL).hostname);
  const unknown = await visitor.post("/auth/passkey-sessions", given(question.challenge));
  expect([unknown.status, unknown.body.code]).toEqual([404, "PASSKEY_UNKNOWN"]);
  // The question is used up, and says nothing about a passkey any more.
  const again = await visitor.post("/auth/passkey-sessions", given(question.challenge));
  expect([again.status, again.body.code]).toEqual([422, "CODE_WRONG"]);
});

test("the list of passkeys says for whom and for which site it is", async () => {
  const person = await t.signIn("Owner of a passkey");
  const { body } = await person.get("/auth/passkeys");
  expect(body.items).toEqual([]);
  expect(body.rpId).toBe(new URL(env.SITE_URL).hostname);
  expect(Buffer.from(body.userId, "base64url").toString("hex")).toBe(person.id.replaceAll("-", ""));
});

test("another site may show our pictures and lead here, and loads nothing else", async () => {
  const visitor = t.client();
  const from = (site: string, mode: string) => ({ "sec-fetch-site": site, "sec-fetch-mode": mode });
  const refused = await visitor.get("/features", from("cross-site", "no-cors"));
  expect([refused.status, refused.body.code]).toEqual([403, "WRONG_ORIGIN"]);
  for (const [site, mode] of [
    ["cross-site", "navigate"],
    ["same-origin", "cors"],
    ["same-site", "cors"],
    ["none", "navigate"],
  ] as const) {
    const reply = await visitor.get("/features", from(site, mode));
    expect(reply.status, `${site} ${mode}`).toBe(200);
    expect(reply.headers["cross-origin-resource-policy"]).toBe("same-origin");
  }
  const picture = await visitor.get("/files/none.webp", from("cross-site", "no-cors"));
  expect(picture.body.code).not.toBe("WRONG_ORIGIN");
  expect(picture.headers["cross-origin-resource-policy"]).toBeUndefined();
});
