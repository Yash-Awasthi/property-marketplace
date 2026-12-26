import { randomBytes } from "node:crypto";
import pg from "pg";
import * as webpush from "web-push";
import { backup, makeBackupKeys, missingRights, restore } from "./backup.ts";
import { buildAllSearch, countOldData } from "./clock.ts";
import { keyedHashes } from "./crypto.ts";
import { connect } from "./db.ts";
import { env } from "./env.ts";
import { stores } from "./files.ts";
import { prepareJobs } from "./jobs.ts";
import { migrate } from "./migrate.ts";
import { contact } from "./modules/identity.ts";
import { moveFiles } from "./move-files.ts";
import { renewNameKeys } from "./name-keys.ts";
import { partnerKeysLeft, rotate } from "./rotate.ts";
import { prepare } from "./seed.ts";
import { settings } from "./settings.ts";
import { smsTexts } from "./sms-texts.ts";
import { checkStoredCards } from "./stored-cards.ts";

/** Work done by a person or a timer at the server. `pnpm manage` alone lists the commands. */
const [command, argument = "", ...more] = process.argv.slice(2);

/** A check after a recovery needs the first right, and the wait for read copies the second. */
function warnOfRights(commands: string[]) {
  for (const command of commands) console.error(`The owner lacks a right. Run as the administrator: ${command};`);
}

const ownerUrl = () => {
  const url = process.env.OWNER_DATABASE_URL;
  if (!url) throw new Error("Set OWNER_DATABASE_URL to the owner's connection string");
  return url;
};

if (command === "keys") {
  const push = webpush.generateVAPIDKeys();
  console.log(`HASH_KEY=${randomBytes(32).toString("hex")}`);
  console.log(`DATA_KEY=${randomBytes(32).toString("hex")}`);
  console.log(`PUSH_PUBLIC_KEY=${push.publicKey}`);
  console.log(`PUSH_PRIVATE_KEY=${push.privateKey}`);
} else if (command === "backup-keys") {
  const pair = makeBackupKeys();
  console.log(`BACKUP_PUBLIC_KEY=${pair.publicKey}`);
  console.log("\nKeep the next line offline, with two people. Without it no backup can be opened.\n");
  console.log(`BACKUP_PRIVATE_KEY=${pair.privateKey}`);
} else if (command === "backup") {
  if (!env.BACKUP_DIR || !env.BACKUP_PUBLIC_KEY) throw new Error("Set BACKUP_DIR and BACKUP_PUBLIC_KEY");
  const made = await backup({
    ownerUrl: ownerUrl(),
    dir: env.BACKUP_DIR,
    publicKey: env.BACKUP_PUBLIC_KEY,
    filesDir: env.FILES_DIR,
    store: stores.remote,
    days: env.BACKUP_DAYS,
  });
  console.log(`Backup ${made.id}: ${made.tables} tables, ${made.files} files. Old backups removed: ${made.removed}`);
  warnOfRights(made.rights);
  if (made.missing.length) console.error(`${made.missing.length} files that the database names are not stored.`);
  // The backup counts, but whoever watches the timer has to look.
  if (made.missing.length || made.rights.length) process.exitCode = 2;
} else if (command === "restore") {
  const secret = process.env.BACKUP_PRIVATE_KEY;
  if (!env.BACKUP_DIR || !secret) throw new Error("Set BACKUP_DIR and BACKUP_PRIVATE_KEY");
  const made = await restore({
    ownerUrl: ownerUrl(),
    dir: env.BACKUP_DIR,
    privateKey: secret,
    filesDir: env.FILES_DIR,
    store: stores.remote,
    ...(argument && { id: argument }),
  });
  console.log(`Restored ${made.id}: ${made.tables} tables, ${made.files} files. Every check passed.`);
  console.log(`Accounts deleted again: ${made.deletedAgain}.`);
} else if (command === "rotate") {
  const done = await rotate(ownerUrl());
  console.log(
    `Written again: ${done.contacts} contacts and secrets, ${done.papers} papers and data copies. Missing files: ${done.missing}. Not readable with any listed key: ${done.unreadable}.`,
  );
  console.log("Run it once more. When all four numbers are 0, DATA_KEYS_OLD can be emptied.");
  console.log(`Partner keys not used since the change of HASH_KEY: ${await partnerKeysLeft(ownerUrl())}.`);
  console.log(
    "Keep HASH_KEYS_OLD until that number is 0, while owners still have broker requests to answer, and for a year after the change: bans on contacts are kept only as hashes.",
  );
} else if (command === "retention") {
  const db = connect(ownerUrl(), 1);
  console.table(await countOldData(db));
  await db.destroy();
  console.log("Nothing was deleted. DELETE_FROM turns a table on, and the worker then deletes every hour.");
} else if (command === "stored-cards") {
  const db = connect(ownerUrl(), 1);
  console.table([await checkStoredCards(db, argument === "delete")]);
  await db.destroy();
  if (argument !== "delete") console.log('Nothing was changed. "stored-cards delete" does it.');
} else if (command === "move-files") {
  if (!stores.remote) throw new Error("Set the STORE_ settings first");
  const done = await moveFiles(ownerUrl(), env.FILES_DIR, stores.remote);
  console.log(
    `Files in the folder: ${done.files}. Copied: ${done.copied}. Already there: ${done.same}. Newer in the store: ${done.differs}. Failed: ${done.failed}.`,
  );
  console.log(`Picture addresses now at the edge: ${done.addresses}.`);
  if (done.finished) console.log("The move is finished. Keep the folder until the next release.");
  else {
    console.error("The move is not finished. Run the same command again.");
    process.exitCode = 2;
  }
} else if (command === "migrate") {
  const applied = await migrate(ownerUrl());
  await prepareJobs(ownerUrl());
  // A server never starts with a half-filled search.
  const db = connect(ownerUrl(), 1);
  await renewNameKeys(db);
  await buildAllSearch(db);
  await db.destroy();
  console.log(`New migrations: ${applied.join(", ") || "none"}`);
  const owner = new pg.Client({ connectionString: ownerUrl() });
  await owner.connect();
  warnOfRights(await missingRights(owner));
  await owner.end();
} else if (command === "prepare") {
  // Places and rules are added, but every state stays closed until an admin opens it.
  await prepare(ownerUrl());
  console.log("The starting places and rules are in.");
} else if (command === "sms-texts") {
  for (const [name, text] of smsTexts(env.SMS_BY_EMAIL, env.ALERT_CONTACT)) console.log(`${name}: ${text}`);
} else if (command === "admin") {
  // Every later role needs two people, so the server appoints until there are two.
  console.log(await appointAdmin(argument));
} else if (command === "passkey-reset") {
  console.log(await resetPasskeys(argument, more));
} else {
  console.error(
    'Use: keys, backup-keys, migrate, prepare, sms-texts, admin <mobile number or email>, passkey-reset <mobile number or email> "<first name>" "<second name>", backup, restore [name], move-files, rotate, retention, or stored-cards [delete]',
  );
  process.exitCode = 1;
}

/** One transaction as the owner. It takes the same lock as the removal of a role. */
async function atServer<T>(work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: ownerUrl() });
  await client.connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock(492002)");
    const result = await work(client);
    await client.query("commit");
    return result;
  } finally {
    await client.end();
  }
}

async function findAccount(client: pg.Client, text: string) {
  const who = contact.parse(text);
  const { rows } = await client.query<{ id: string; active: boolean }>(
    `select id, status = 'active' and delete_after is null as active from account
     where ${who.kind === "email" ? "email_hash" : "phone_hash"} = any($1::bytea[])`,
    [keyedHashes(who.value)],
  );
  return rows[0];
}

function record(client: pg.Client, action: string, accountId: string, details: object = {}) {
  return client.query(
    "insert into audit_event (action, subject_type, subject_id, reason, details) values ($1, 'account', $2, 'Done at the server', $3)",
    [action, accountId, JSON.stringify(details)],
  );
}

function appointAdmin(text: string) {
  return atServer(async (client) => {
    const { rows } = await client.query<{ total: number }>(
      `select count(*)::int as total from account_role r join account a on a.id = r.account_id
       where r.role = 'admin' and a.status = 'active' and a.delete_after is null`,
    );
    if (rows[0]!.total >= settings.administrators) {
      return "Nothing changed. Two administrators are active, so they give every further role.";
    }
    const account = await findAccount(client, text);
    const added =
      account?.active &&
      (
        await client.query(
          "insert into account_role (account_id, role) values ($1, 'admin') on conflict do nothing returning role",
          [account.id],
        )
      ).rowCount;
    if (!account || !added) {
      return "Nothing changed. They must have signed in once, have an active account and not be an administrator.";
    }
    await record(client, "role.server_admin", account.id);
    return "This person is now an administrator.";
  });
}

/** For when no second administrator is left to approve a reset. */
function resetPasskeys(text: string, names: string[]) {
  const [first = "", second = ""] = names.map((name) => name.trim());
  if (!first || !second || first.toLowerCase() === second.toLowerCase()) {
    process.exitCode = 1;
    return "Name the two different people who decided this.";
  }
  return atServer(async (client) => {
    const account = await findAccount(client, text);
    const removed = account && (await client.query("delete from passkey where account_id = $1", [account.id])).rowCount;
    if (!account || !removed) return "Nothing changed. This account has no passkey.";
    await client.query("delete from passkey_challenge where account_id = $1", [account.id]);
    await client.query("update session set revoked_at = now() where account_id = $1 and revoked_at is null", [
      account.id,
    ]);
    await record(client, "passkey.reset", account.id, { decidedBy: [first, second] });
    return "The passkeys are removed. This person signs in with a code and adds two new ones.";
  });
}
