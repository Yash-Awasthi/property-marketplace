import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "./env.ts";

const bytes = (hex: string) => Buffer.from(hex, "hex");
const hashKeys = [env.HASH_KEY, ...env.HASH_KEYS_OLD].map(bytes);

export const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest();
export const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);
export const newToken = () => randomBytes(32).toString("base64url");

const hashWith = (key: Buffer, value: string) => createHmac("sha256", key).update(value).digest();
/** Finds the same phone or email again without storing it in plain form. */
export const keyedHash = (value: string) => hashWith(hashKeys[0]!, value);
/** The same with every listed key, to find what was saved before the key changed. */
export const keyedHashes = (value: string) => hashKeys.map((key) => hashWith(key, value));

/** Encrypted values start with this mark and the number of their key. Older ones have neither. */
const MARK = Buffer.from("NKS1");
const HEAD = MARK.length + 4;
const dataKeys = [env.DATA_KEY, ...env.DATA_KEYS_OLD].map((hex) => ({
  key: bytes(hex),
  number: sha256(Buffer.concat([Buffer.from("key number"), bytes(hex)])).subarray(0, 4),
}));
const current = dataKeys[0]!;

const isMarked = (data: Buffer) => data.subarray(0, MARK.length).equals(MARK);
export const needsNewKey = (data: Buffer) =>
  !isMarked(data) || !data.subarray(MARK.length, HEAD).equals(current.number);

export function encryptFile(data: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", current.key, iv);
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([MARK, current.number, iv, cipher.getAuthTag(), body]);
}

function openWith(key: Buffer, data: Buffer): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
}

export function decryptFile(data: Buffer): Buffer {
  if (isMarked(data)) {
    const made = dataKeys.find(({ number }) => number.equals(data.subarray(MARK.length, HEAD)));
    if (!made) throw new Error("This was encrypted with a key that is not in DATA_KEY or DATA_KEYS_OLD");
    return openWith(made.key, data.subarray(HEAD));
  }
  for (const [index, { key }] of dataKeys.entries()) {
    try {
      return openWith(key, data);
    } catch (error) {
      if (index === dataKeys.length - 1) throw error;
    }
  }
  throw new Error("No key");
}

export const encrypt = (text: string) => encryptFile(Buffer.from(text, "utf8"));
export const decrypt = (data: Buffer) => decryptFile(data).toString("utf8");
