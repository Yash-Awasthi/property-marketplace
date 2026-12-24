import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "./env.ts";

const hashKey = Buffer.from(env.HASH_KEY, "hex");
const dataKey = Buffer.from(env.DATA_KEY, "hex");

/** Finds the same phone or email again without storing it in plain form. */
export const keyedHash = (value: string) => createHmac("sha256", hashKey).update(value).digest();
export const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest();
export const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);
export const newToken = () => randomBytes(32).toString("base64url");

export function encrypt(text: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", dataKey, iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function decrypt(data: Buffer): string {
  const decipher = createDecipheriv("aes-256-gcm", dataKey, data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
}
