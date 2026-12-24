import { createCipheriv, randomBytes } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";

const [first, second, third] = ["1", "2", "3"].map((digit) => digit.repeat(64)) as [string, string, string];

/** The program as it starts with these keys. */
async function withKeys(data: string, old = "", hash = first, oldHash = "") {
  vi.stubEnv("DATA_KEY", data);
  vi.stubEnv("DATA_KEYS_OLD", old);
  vi.stubEnv("HASH_KEY", hash);
  vi.stubEnv("HASH_KEYS_OLD", oldHash);
  vi.resetModules();
  return import("../src/crypto.ts");
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** How values were written before keys had numbers. */
function unmarked(key: string, text: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "hex"), iv);
  const body = Buffer.concat([cipher.update(text), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

test("a new key opens what older keys made, with and without a mark", async () => {
  const before = await withKeys(first);
  const marked = before.encrypt("+919876543210");
  expect(before.needsNewKey(marked)).toBe(false);

  const after = await withKeys(second, `${third}, ${first}`);
  expect(after.decrypt(marked)).toBe("+919876543210");
  expect(after.decrypt(unmarked(first, "old"))).toBe("old");
  expect(after.decrypt(unmarked(second, "newer"))).toBe("newer");
  expect(after.needsNewKey(marked)).toBe(true);
  expect(after.needsNewKey(unmarked(second, "newer"))).toBe(true);
  expect(after.needsNewKey(after.encrypt("x"))).toBe(false);
});

test("a key that is not listed opens nothing", async () => {
  const marked = (await withKeys(first)).encrypt("secret");
  const other = await withKeys(second);
  expect(() => other.decrypt(marked)).toThrow("not in DATA_KEY");
  expect(() => other.decrypt(unmarked(first, "secret"))).toThrow();
});

test("a changed byte is noticed", async () => {
  const { encrypt, decrypt } = await withKeys(first);
  const data = encrypt("secret");
  data[data.length - 1]! ^= 1;
  expect(() => decrypt(data)).toThrow();
});

test("a contact is found by its old and new hash", async () => {
  const before = (await withKeys(first, "", first)).keyedHash("a@b.in");
  const after = await withKeys(first, "", second, first);
  expect(after.keyedHash("a@b.in").equals(before)).toBe(false);
  expect(after.keyedHashes("a@b.in").some((hash) => hash.equals(before))).toBe(true);
});
