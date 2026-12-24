import { z } from "zod";

const key = z.string().regex(/^[0-9a-f]{64}$/, "must be 32 bytes in hex");
const DEV_KEY = "0123456789abcdef".repeat(4);
const list = z.string().transform((text) =>
  text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean),
);
const json = <T extends z.ZodType>(shape: T) =>
  z
    .string()
    .transform((text, ctx) => {
      try {
        return JSON.parse(text) as unknown;
      } catch {
        ctx.addIssue({ code: "custom", message: "must be JSON" });
        return z.NEVER;
      }
    })
    .pipe(shape);
const words = z.record(z.string(), z.string());

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().default("postgres://api:dev-only@localhost:55432/marketplace"),
  WORKER_DATABASE_URL: z.string().default("postgres://worker:dev-only@localhost:55432/marketplace"),
  PORT: z.coerce.number().default(4320),
  HOST: z.string().default("127.0.0.1"),
  /** How many proxies of ours stand in front. 0 believes no forwarded address. */
  PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  SITE_URL: z.url().default("http://localhost:4310"),
  SITE_NAME: z.string().default("Naksha"),
  /** Browser notices are free, but need a pair of keys made once: pnpm --filter server manage keys */
  PUSH_PUBLIC_KEY: z.string().optional(),
  PUSH_PRIVATE_KEY: z.string().optional(),
  /** Set only when a payment company is chosen. Until then no payment can be recorded. */
  PAYMENT_SECRET: z.string().min(32).optional(),
  /** Staff must sign in with a passkey. Tests and the development copy switch this off. */
  STAFF_PASSKEY: z.enum(["on", "off"]).default("on"),
  HASH_KEY: key.default(DEV_KEY),
  DATA_KEY: key.default(DEV_KEY),
  /** Keys that were used before. They open old values and never make new ones. */
  HASH_KEYS_OLD: list.pipe(z.array(key)).default([]),
  DATA_KEYS_OLD: list.pipe(z.array(key)).default([]),
  FILES_DIR: z.string().default(".data/files"),
  /** Looks for phone numbers inside photos. Slow, so most tests switch it off. */
  READ_PICTURES: z.enum(["on", "off"]).default("on"),
  /** Our own ClamAV as host:port. Without it nothing is scanned, so production needs it. */
  CLAMAV: z
    .string()
    .regex(/^[^:\s]+:\d+$/)
    .optional(),
  /** One request log file a day, next to the screen. */
  LOG_DIR: z.string().optional(),
  LOG_DAYS: z.coerce.number().int().min(365).default(366),
  /** "inbox" keeps codes in memory and in the log, for development only. "off" closes sign-in by mobile number. */
  SMS_PROVIDER: z.enum(["inbox", "http", "off"]).default("inbox"),
  SMS_URL: z.url().optional(),
  SMS_HEADERS: json(words).default({}),
  /** The provider's request, with {to}, {text} and {template} where they belong. */
  SMS_BODY: json(words).default({ to: "{to}", text: "{text}", template: "{template}" }),
  SMS_FORMAT: z.enum(["json", "form"]).default("json"),
  /** Our registered template number for each message. A message without one is not sent. */
  SMS_TEMPLATES: json(words).default({}),
  EMAIL_PROVIDER: z.enum(["inbox", "smtp", "off"]).default("inbox"),
  SMTP_URL: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  /** Another disk or a mounted remote folder. This server can lock a backup but not open it. */
  BACKUP_DIR: z.string().optional(),
  BACKUP_PUBLIC_KEY: z.string().optional(),
  BACKUP_DAYS: z.coerce.number().int().min(1).default(35),
  METRICS_TOKEN: z.string().min(24).optional(),
  /** The mobile number or email address that hears about faults. */
  ALERT_CONTACT: z.string().optional(),
  /** Our own call relay. The secret is shared with it and never leaves the server. */
  TURN_URLS: list.default([]),
  TURN_SECRET: z.string().min(16).optional(),
});

export const env = schema.parse(process.env);

/** What would make this setup unsafe for real people. */
export function problemsIn(value: typeof env): string[] {
  const found: [boolean, string][] = [
    [value.SMS_PROVIDER === "inbox", "SMS_PROVIDER"],
    [value.EMAIL_PROVIDER === "inbox", "EMAIL_PROVIDER"],
    [value.SMS_PROVIDER === "off" && value.EMAIL_PROVIDER === "off", "SMS_PROVIDER or EMAIL_PROVIDER"],
    [value.SMS_PROVIDER === "http" && !value.SMS_URL?.startsWith("https:"), "SMS_URL"],
    [value.SMS_PROVIDER === "http" && !value.SMS_TEMPLATES.sign_in_code, "SMS_TEMPLATES"],
    [value.EMAIL_PROVIDER === "smtp" && !(value.SMTP_URL && value.EMAIL_FROM), "SMTP_URL and EMAIL_FROM"],
    [value.READ_PICTURES === "off", "READ_PICTURES"],
    [value.STAFF_PASSKEY === "off", "STAFF_PASSKEY"],
    [value.HASH_KEY === DEV_KEY, "HASH_KEY"],
    [value.DATA_KEY === DEV_KEY, "DATA_KEY"],
    [value.DATABASE_URL.includes("dev-only"), "DATABASE_URL"],
    [value.WORKER_DATABASE_URL.includes("dev-only"), "WORKER_DATABASE_URL"],
    [!value.CLAMAV, "CLAMAV"],
    [!value.LOG_DIR, "LOG_DIR"],
    [!(value.BACKUP_DIR && value.BACKUP_PUBLIC_KEY), "BACKUP_DIR and BACKUP_PUBLIC_KEY"],
    [!value.ALERT_CONTACT, "ALERT_CONTACT"],
    [value.TURN_URLS.length > 0 && !value.TURN_SECRET, "TURN_SECRET"],
    [!value.SITE_URL.startsWith("https:"), "SITE_URL"],
  ];
  return found.filter(([bad]) => bad).map(([, name]) => name);
}

if (env.NODE_ENV === "production") {
  const unsafe = problemsIn(env);
  if (unsafe.length) throw new Error(`These settings are missing or unsafe for production: ${unsafe.join(", ")}`);
}
