import { z } from "zod";

const key = z.string().regex(/^[0-9a-f]{64}$/, "must be 32 bytes in hex");
const DEV_KEY = "0123456789abcdef".repeat(4);

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().default("postgres://api:dev-only@localhost:55432/marketplace"),
  WORKER_DATABASE_URL: z.string().default("postgres://worker:dev-only@localhost:55432/marketplace"),
  PORT: z.coerce.number().default(4320),
  HOST: z.string().default("127.0.0.1"),
  SITE_URL: z.url().default("http://localhost:4310"),
  HASH_KEY: key.default(DEV_KEY),
  DATA_KEY: key.default(DEV_KEY),
  FILES_DIR: z.string().default(".data/files"),
  /** "inbox" keeps codes in memory and in the log, for development only. */
  SMS_PROVIDER: z.enum(["inbox"]).default("inbox"),
});

export const env = schema.parse(process.env);

if (env.NODE_ENV === "production") {
  const unsafe = [
    env.SMS_PROVIDER === "inbox" && "SMS_PROVIDER",
    env.HASH_KEY === DEV_KEY && "HASH_KEY",
    env.DATA_KEY === DEV_KEY && "DATA_KEY",
    env.DATABASE_URL.includes("dev-only") && "DATABASE_URL",
    env.WORKER_DATABASE_URL.includes("dev-only") && "WORKER_DATABASE_URL",
  ].filter(Boolean);
  if (unsafe.length) throw new Error(`Development settings are not allowed in production: ${unsafe.join(", ")}`);
}
