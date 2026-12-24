import { createHash } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import { ApiError, api, onFreshCheck } from "./api";
import { FIELD_TEXTS, fieldText } from "./field-text";
import { englishWords } from "./format";

type Sent = { headers: Record<string, string> };

const page = (lang: "en" | "hi") => vi.stubGlobal("document", { documentElement: { lang } });
const answer = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });

/** Answers in order and keeps what was sent with each request. */
function server(...answers: ReturnType<typeof answer>[]) {
  const sent: { path: string; headers: Record<string, string> }[] = [];
  vi.stubGlobal("fetch", async (path: string, request: Sent) => {
    sent.push({ path, headers: { ...request.headers } });
    return answers.shift();
  });
  return sent;
}

const refusal = (fields: Record<string, string>, problems?: unknown) =>
  new ApiError(400, { code: "BAD_REQUEST", fields, problems });

afterEach(() => {
  vi.unstubAllGlobals();
  onFreshCheck(async () => false);
});

test("each field code has a text in both languages, with no English in the Hindi one", () => {
  const values = { least: 100000, most: 5, days: 30 };
  for (const code of Object.keys(FIELD_TEXTS)) {
    for (const lang of ["en", "hi"] as const) {
      expect(fieldText(lang, { code, values }), `${code} ${lang}`).not.toMatch(/^$|[{}]/);
    }
    expect(englishWords(fieldText("hi", { code, values })), code).toEqual([]);
  }
});

test("a field error is shown in the language of the page, with its numbers", () => {
  const fields = { price: "Too small", name: "Say your full name" };
  const problems = { price: { code: "too_small", values: { least: 100000 } }, name: { code: "wrong" } };
  page("hi");
  expect(refusal(fields, problems).fields).toEqual({ price: "1,00,000 या उससे अधिक लिखें", name: "यह जानकारी जाँचें" });
  page("en");
  expect(refusal(fields, problems).fields).toEqual({ price: "Enter 1,00,000 or more", name: "Say your full name" });
  expect(refusal(fields).fields).toEqual(fields);
});

test("a small task is solved and the same request is sent again", async () => {
  page("en");
  const task = { salt: "abc", bits: 9, signature: "sig", ends: 1900000000 };
  const sent = server(answer(429, { code: "SMALL_TASK", task }), answer(200, { done: true }));
  expect(await api("/reports", { method: "POST", body: {} })).toEqual({ done: true });
  const [salt, number, ends, signature] = sent[1]!.headers["small-task"]!.split(".");
  expect([salt, ends, signature]).toEqual(["abc", "1900000000", "sig"]);
  const hash = createHash("sha256").update(`abc:${number}`).digest();
  expect(hash.readUInt16BE(0) >>> 7).toBe(0);
  expect(sent[1]!.headers["idempotency-key"]).toBe(sent[0]!.headers["idempotency-key"]);
});

test("after a fresh check the request is sent again, and without one the refusal stays", async () => {
  page("en");
  const refused = () => answer(403, { code: "FRESH_CHECK" });
  onFreshCheck(async () => true);
  let sent = server(refused(), answer(200, { done: true }));
  expect(await api("/me/contacts", { method: "PUT", body: {} })).toEqual({ done: true });
  expect(sent).toHaveLength(2);
  sent = server(refused(), refused());
  await expect(api("/me/contacts")).rejects.toMatchObject({ code: "FRESH_CHECK" });
  expect(sent).toHaveLength(2);
  onFreshCheck(async () => false);
  sent = server(refused());
  await expect(api("/me/contacts")).rejects.toMatchObject({ code: "FRESH_CHECK" });
  expect(sent).toHaveLength(1);
});
