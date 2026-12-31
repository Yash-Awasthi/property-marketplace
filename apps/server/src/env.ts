import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseEnv } from "node:util";
import { z } from "zod";
import { smsNeeded } from "./sms-kinds.ts";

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
  /** No default: a server that forgot it must not run as a development copy. */
  NODE_ENV: z.enum(["development", "test", "production"]),
  DATABASE_URL: z.string().default("postgres://api:dev-only@localhost:55432/marketplace"),
  WORKER_DATABASE_URL: z.string().default("postgres://worker:dev-only@localhost:55432/marketplace"),
  /**
   * The same logins through PgBouncer, for the queries of the program. The two addresses above stay
   * direct: LISTEN and the job queue need a connection of their own.
   */
  POOL_DATABASE_URL: z.string().optional(),
  WORKER_POOL_DATABASE_URL: z.string().optional(),
  /** The same login on a copy of the database that follows the main one, for public pages. */
  READ_DATABASE_URL: z.string().optional(),
  /** "media" does only the heavy work on files. "send" does everything else and the clock. */
  WORKER_PART: z.enum(["all", "send", "media"]).default("all"),
  PORT: z.coerce.number().default(4320),
  HOST: z.string().default("127.0.0.1"),
  /** How many proxies of ours stand in front. 0 believes no forwarded address. */
  PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  SITE_URL: z.url().default("http://localhost:4310"),
  SITE_NAME: z.string().optional(),
  /** Where the worker reaches each website server inside our own network, with commas between, and the secret both know. Without them pages end by time only. */
  WEB_ADDRESS: list.pipe(z.array(z.url())).default([]),
  REFRESH_SECRET: z.string().min(24).optional(),
  /** Named to everyone who reports something, as the law asks. */
  GRIEVANCE_OFFICER: z.string().trim().optional(),
  /** For people who cannot sign in. The number only when somebody answers it. */
  CARE_EMAIL: z.email().optional(),
  CARE_PHONE: z.string().trim().optional(),
  MESSAGE_MODEL_KEY: z.string().trim().optional(),
  MESSAGE_MODEL_URL: z.url().default("https://api.anthropic.com/v1/messages"),
  MESSAGE_MODEL: z.string().default("claude-haiku-5-5"),
  /** Lets anyone read the last code sent to a number. */
  DEV_INBOX: z.enum(["on", "off"]).default("off"),
  /** Our own map with the address of its folder, or a paid one with our key for it. */
  MAP_SUPPLIER: z.enum(["own", "mappls", "google"]).optional(),
  MAP_KEY: z.string().optional(),
  /** Another key, for the server alone: the one above is seen by every visitor. */
  MAP_SERVER_KEY: z.string().trim().optional(),
  /** Browser notices are free, but need a pair of keys made once: pnpm --filter server manage keys */
  PUSH_PUBLIC_KEY: z.string().optional(),
  PUSH_PRIVATE_KEY: z.string().optional(),
  /** Set only when a payment company is chosen. Until then no payment can be recorded. */
  PAYMENT_SECRET: z.string().min(32).optional(),
  /** The adapter in payment-company.ts. */
  PAYMENT_COMPANY: z.string().optional(),
  RAZORPAY_KEY_ID: z.string().trim().optional(),
  RAZORPAY_KEY_SECRET: z.string().trim().optional(),
  /** Our own tax number and address, as they stand on every invoice. */
  TAX_NUMBER: z
    .string()
    .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/)
    .optional(),
  TAX_ADDRESS: z.string().trim().max(300).optional(),
  /** Staff must sign in with a passkey. Tests and the development copy switch this off. */
  STAFF_PASSKEY: z.enum(["on", "off"]).default("on"),
  HASH_KEY: key.default(DEV_KEY),
  DATA_KEY: key.default(DEV_KEY),
  /** Keys that were used before. They open old values and never make new ones. */
  HASH_KEYS_OLD: list.pipe(z.array(key)).default([]),
  DATA_KEYS_OLD: list.pipe(z.array(key)).default([]),
  FILES_DIR: z.string().default(".data/files"),
  /** An S3-compatible store that all servers share. Without it the files stay in FILES_DIR. */
  STORE_ENDPOINT: z.url().optional(),
  STORE_REGION: z.string().default("ap-south-1"),
  STORE_PUBLIC_BUCKET: z.string().optional(),
  STORE_PUBLIC_KEY_ID: z.string().optional(),
  STORE_PUBLIC_SECRET: z.string().optional(),
  STORE_PRIVATE_BUCKET: z.string().optional(),
  STORE_PRIVATE_KEY_ID: z.string().optional(),
  STORE_PRIVATE_SECRET: z.string().optional(),
  /** Where the edge shows the public bucket. */
  STORE_PUBLIC_URL: z.url().optional(),
  /** Asked to forget removed files. Without it nothing is asked. */
  EDGE_PURGE_URL: z.url().optional(),
  EDGE_PURGE_SECRET: z.string().min(24).optional(),
  /** Looks for phone numbers inside photos. Slow, so most tests switch it off. */
  READ_PICTURES: z.enum(["on", "off"]).default("on"),
  /** The ffmpeg of this server. Without it videos keep to MP4 with H.264. */
  VIDEO_CONVERTER: z.string().optional(),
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
  /** Our registered template number for each message, with _hi for Hindi. A message without one is not sent. */
  SMS_TEMPLATES: json(words).default({}),
  /** Ends an SMS with a code in a line for the phone, which then fills the code in on our site. Part of the template. */
  SMS_CODE_LINE: z.enum(["on", "off"]).default("off"),
  /** Notices that go by email and never by SMS, so they need no template. */
  SMS_BY_EMAIL: list.default([]),
  /** Codes go by WhatsApp first and by SMS when that fails. "cloud" is the Cloud API of Meta. */
  WHATSAPP_PROVIDER: z.enum(["inbox", "cloud", "off"]).default("off"),
  /** With the version and our number: https://graph.facebook.com/v23.0/<phone number id>/messages */
  WHATSAPP_URL: z.url().optional(),
  WHATSAPP_TOKEN: z.string().trim().optional(),
  /** The approved authentication template, in English and Hindi under the same name. */
  WHATSAPP_TEMPLATE: z.string().trim().optional(),
  /** Meta signs what it tells us with the secret of the app, and shows the second word when the address is set up. */
  WHATSAPP_APP_SECRET: z.string().trim().min(16).optional(),
  WHATSAPP_VERIFY: z.string().trim().min(16).optional(),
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
  /** Asked each minute. A watcher outside our servers calls us by its own way when the asking stops. */
  WATCHER_URL: z.url().optional(),
  /** Our own call relay. The secret is shared with it and never leaves the server. */
  TURN_URLS: list.default([]),
  TURN_SECRET: z.string().min(16).optional(),
  /** Both are read in settings.ts. They are here for what production asks of them. */
  SWITCHES: z.string().optional(),
  DELETE_FROM: z.string().optional(),
});

/** A folder of its own, and on another disk when both are already there. */
function apart(backup: string, files: string): boolean {
  const holds = (outer: string, inner: string) => {
    const path = relative(resolve(outer), resolve(inner));
    return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
  };
  if (holds(files, backup) || holds(backup, files)) return false;
  const disk = (path: string) => statSync(path, { throwIfNoEntry: false })?.dev;
  const found = disk(backup);
  return found === undefined || found !== disk(files);
}

const STORE_NAMES = [
  "STORE_ENDPOINT",
  "STORE_PUBLIC_BUCKET",
  "STORE_PUBLIC_KEY_ID",
  "STORE_PUBLIC_SECRET",
  "STORE_PRIVATE_BUCKET",
  "STORE_PRIVATE_KEY_ID",
  "STORE_PRIVATE_SECRET",
  "STORE_PUBLIC_URL",
] as const;

function storeProblems(value: z.infer<typeof schema>): [boolean, string, string][] {
  const unset = STORE_NAMES.filter((name) => !value[name]);
  const secure = (url?: string) => !url || url.startsWith("https:");
  return [
    [unset.length > 0, unset.join(", "), "all STORE_ settings"],
    [!secure(value.STORE_ENDPOINT), "STORE_ENDPOINT", "an https address"],
    [!secure(value.STORE_PUBLIC_URL), "STORE_PUBLIC_URL", "an https address"],
    [
      !unset.length && value.STORE_PUBLIC_BUCKET === value.STORE_PRIVATE_BUCKET,
      "STORE_PRIVATE_BUCKET",
      "another bucket than the public one",
    ],
    [
      !unset.length && value.STORE_PUBLIC_KEY_ID === value.STORE_PRIVATE_KEY_ID,
      "STORE_PRIVATE_KEY_ID",
      "another key than the public one",
    ],
    [!(value.EDGE_PURGE_URL && value.EDGE_PURGE_SECRET), "EDGE_PURGE_URL and EDGE_PURGE_SECRET", "both set"],
    [!secure(value.EDGE_PURGE_URL), "EDGE_PURGE_URL", "an https address"],
  ];
}

/** What would make this setup unsafe for real people. */
export function problemsIn(value: z.infer<typeof schema>): string[] {
  const missing =
    value.SMS_PROVIDER === "http"
      ? smsNeeded(value.SMS_BY_EMAIL, value.ALERT_CONTACT).filter((name) => !value.SMS_TEMPLATES[name])
      : [];
  const alertByPhone = !!value.ALERT_CONTACT && !value.ALERT_CONTACT.includes("@");
  const callsOn = !value.SWITCHES?.split(",").some((part) => part.replaceAll(" ", "") === "calls=off");
  const found: [boolean, string, string][] = [
    [value.SMS_PROVIDER === "inbox", "SMS_PROVIDER", "http or off"],
    [value.EMAIL_PROVIDER === "inbox", "EMAIL_PROVIDER", "smtp or off"],
    [
      value.SMS_PROVIDER === "off" && value.EMAIL_PROVIDER === "off",
      "SMS_PROVIDER or EMAIL_PROVIDER",
      "one of them on",
    ],
    [value.WHATSAPP_PROVIDER === "inbox", "WHATSAPP_PROVIDER", "cloud or off"],
    [
      value.WHATSAPP_PROVIDER === "cloud" &&
        !(value.WHATSAPP_URL?.startsWith("https:") && value.WHATSAPP_TOKEN && value.WHATSAPP_TEMPLATE),
      "WHATSAPP_URL, WHATSAPP_TOKEN and WHATSAPP_TEMPLATE",
      "set, with an https address",
    ],
    [value.SMS_PROVIDER === "http" && !value.SMS_URL?.startsWith("https:"), "SMS_URL", "an https address"],
    [missing.length > 0, "SMS_TEMPLATES", `templates for ${missing.join(", ")}`],
    [value.SMS_BY_EMAIL.includes("sign_in_code"), "SMS_BY_EMAIL", "notices only, not sign_in_code"],
    [value.SMS_BY_EMAIL.length > 0 && value.EMAIL_PROVIDER === "off", "EMAIL_PROVIDER", "on, for SMS_BY_EMAIL"],
    [value.EMAIL_PROVIDER === "smtp" && !(value.SMTP_URL && value.EMAIL_FROM), "SMTP_URL and EMAIL_FROM", "both set"],
    [value.DEV_INBOX === "on", "DEV_INBOX", "off"],
    [value.READ_PICTURES === "off", "READ_PICTURES", "on"],
    [value.STAFF_PASSKEY === "off", "STAFF_PASSKEY", "on"],
    [value.HASH_KEY === DEV_KEY, "HASH_KEY", "a key of your own"],
    [value.DATA_KEY === DEV_KEY, "DATA_KEY", "a key of your own"],
    [value.DATABASE_URL.includes("dev-only"), "DATABASE_URL", "your own database and password"],
    [value.WORKER_DATABASE_URL.includes("dev-only"), "WORKER_DATABASE_URL", "your own database and password"],
    [!!value.POOL_DATABASE_URL?.includes("dev-only"), "POOL_DATABASE_URL", "your own database and password"],
    [
      !!value.WORKER_POOL_DATABASE_URL?.includes("dev-only"),
      "WORKER_POOL_DATABASE_URL",
      "your own database and password",
    ],
    [value.PROXY_HOPS < 1, "PROXY_HOPS", "the number of our proxies, at least 1"],
    [!value.PUSH_PUBLIC_KEY !== !value.PUSH_PRIVATE_KEY, "PUSH_PUBLIC_KEY and PUSH_PRIVATE_KEY", "both or neither"],
    [!value.CLAMAV, "CLAMAV", "the scanner as host:port"],
    [!value.LOG_DIR, "LOG_DIR", "a folder for the request logs"],
    [!(value.BACKUP_DIR && value.BACKUP_PUBLIC_KEY), "BACKUP_DIR and BACKUP_PUBLIC_KEY", "both set"],
    [!!value.BACKUP_DIR && !apart(value.BACKUP_DIR, value.FILES_DIR), "BACKUP_DIR", "another disk than FILES_DIR"],
    [!value.METRICS_TOKEN, "METRICS_TOKEN", "a secret of 24 characters or more"],
    [!value.MAP_SUPPLIER, "MAP_SUPPLIER", "mappls"],
    [!value.MAP_KEY, "MAP_KEY", "the key from the map supplier"],
    [!value.ALERT_CONTACT, "ALERT_CONTACT", "who hears about faults"],
    [alertByPhone && value.SMS_PROVIDER === "off", "ALERT_CONTACT", "an address on a channel that is on"],
    [value.TURN_URLS.length > 0 && !value.TURN_SECRET, "TURN_SECRET", "the secret shared with the relay"],
    [!value.SITE_URL.startsWith("https:"), "SITE_URL", "an https address"],
    [!value.SITE_NAME, "SITE_NAME", "the name of the site"],
    [!value.GRIEVANCE_OFFICER, "GRIEVANCE_OFFICER", "who is named for complaints"],
    [!value.REFRESH_SECRET, "REFRESH_SECRET", "a secret of 24 characters or more"],
    [callsOn && !value.TURN_URLS.length, "TURN_URLS", "our own call relay, while calls are on"],
    [!value.DELETE_FROM, "DELETE_FROM", "all, a list of tables, or none"],
    ...storeProblems(value),
  ];
  return found.filter(([bad]) => bad).map(([, name, expected]) => `${name}: ${expected}`);
}

/** Reads the settings, or names every one that is wrong. An empty value counts as not set. */
export function readSettings(
  source: Record<string, string | undefined>,
): z.infer<typeof schema> & { SITE_NAME: string } {
  const given = Object.fromEntries(Object.entries(source).filter(([, value]) => value));
  let read = schema.safeParse(given);
  const wrong: string[] = [];
  if (!read.success) {
    for (const issue of read.error.issues) {
      const name = String(issue.path[0]);
      wrong.push(`${name}: ${issue.message}`);
      delete given[name];
    }
    // Read once more without them, so that the other problems are named in the same go.
    read = schema.safeParse({ ...given, NODE_ENV: given.NODE_ENV ?? "development" });
  }
  if (read.success && read.data.NODE_ENV === "production") {
    const named = new Set(wrong.map((line) => line.split(":")[0]));
    wrong.push(...problemsIn(read.data).filter((line) => !named.has(line.split(":")[0])));
  }
  if (wrong.length || !read.success) throw new Error(`These settings are missing or unsafe:\n${wrong.join("\n")}`);
  const { data } = read;
  // Browser notices are offered only with both keys.
  if (!data.PUSH_PUBLIC_KEY || !data.PUSH_PRIVATE_KEY) {
    data.PUSH_PUBLIC_KEY = data.PUSH_PRIVATE_KEY = undefined;
  }
  return { ...data, SITE_NAME: data.SITE_NAME ?? "Naksha" };
}

/** Said at the start, so nobody is surprised that one way of signing in is closed. */
export function signInWays(
  value: Pick<z.infer<typeof schema>, "SMS_PROVIDER" | "EMAIL_PROVIDER" | "WHATSAPP_PROVIDER">,
): string {
  const phone =
    value.WHATSAPP_PROVIDER !== "off"
      ? "open, by WhatsApp first"
      : value.SMS_PROVIDER === "off"
        ? "closed (SMS_PROVIDER=off)"
        : "open";
  const email = value.EMAIL_PROVIDER === "off" ? "closed (EMAIL_PROVIDER=off)" : "open";
  return `Sign-in by mobile number is ${phone}. Sign-in by email is ${email}.`;
}

/** Secrets that systemd unlocked from its protected store, in lines like those of site.env. */
export function storedSecrets(folder: string | undefined): Record<string, string | undefined> {
  const file = folder ? join(folder, "marketplace.secrets") : "";
  return file && existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
}

// They win over the environment, and code that reads process.env finds them too.
Object.assign(process.env, storedSecrets(process.env.CREDENTIALS_DIRECTORY));
export const env = readSettings(process.env);
if (env.NODE_ENV === "production") console.log(signInWays(env));
