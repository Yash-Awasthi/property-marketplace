import { randomBytes } from "node:crypto";
import pg from "pg";
import * as webpush from "web-push";
import { backup, makeBackupKeys, restore } from "./backup.ts";
import { keyedHash } from "./crypto.ts";
import { env } from "./env.ts";
import { prepareJobs } from "./jobs.ts";
import { migrate } from "./migrate.ts";
import { contact } from "./modules/identity.ts";
import { rotate } from "./rotate.ts";
import { seed } from "./seed.ts";

/** Work done by a person or a timer at the server. `pnpm manage` alone lists the commands. */
const [command, argument = ""] = process.argv.slice(2);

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
    days: env.BACKUP_DAYS,
  });
  console.log(`Backup ${made.id}: ${made.tables} tables, ${made.files} files. Old backups removed: ${made.removed}`);
} else if (command === "restore") {
  const secret = process.env.BACKUP_PRIVATE_KEY;
  if (!env.BACKUP_DIR || !secret) throw new Error("Set BACKUP_DIR and BACKUP_PRIVATE_KEY");
  const made = await restore({
    ownerUrl: ownerUrl(),
    dir: env.BACKUP_DIR,
    privateKey: secret,
    filesDir: env.FILES_DIR,
    ...(argument && { id: argument }),
  });
  console.log(`Restored ${made.id}: ${made.tables} tables, ${made.files} files. Every check passed.`);
  console.log(`Accounts deleted again: ${made.deletedAgain}.`);
} else if (command === "rotate") {
  const done = await rotate(ownerUrl());
  console.log(
    `Written again: ${done.contacts} contacts and ${done.papers} papers. Missing files: ${done.missing}. Not readable with any listed key: ${done.unreadable}.`,
  );
  console.log("Run it once more. When all four numbers are 0, DATA_KEYS_OLD can be emptied.");
  console.log("Keep HASH_KEYS_OLD while owners still have broker requests to answer.");
} else if (command === "migrate") {
  const applied = await migrate(ownerUrl());
  await prepareJobs(ownerUrl());
  // Places and rules are added, but every state stays closed until an admin opens it.
  await seed(ownerUrl(), false);
  console.log(`New migrations: ${applied.join(", ") || "none"}`);
} else if (command === "admin") {
  // Every later role needs two people. The first admin has nobody to ask.
  const client = new pg.Client({ connectionString: ownerUrl() });
  await client.connect();
  try {
    const who = contact.parse(argument);
    const { rows } = await client.query(
      `insert into account_role (account_id, role)
       select id, 'admin' from account
       where ${who.kind === "email" ? "email_hash" : "phone_hash"} = $1
         and not exists (select 1 from account_role where role = 'admin')
       returning account_id`,
      [keyedHash(who.value)],
    );
    if (rows[0]) {
      await client.query(
        "insert into audit_event (action, subject_type, subject_id, reason) values ('role.first_admin', 'account', $1, 'Given at the server')",
        [rows[0].account_id],
      );
    }
    console.log(
      rows[0]
        ? "This person is now the first admin."
        : "Nothing changed. They must sign in once, and no admin may exist.",
    );
  } finally {
    await client.end();
  }
} else {
  console.error("Use: keys, backup-keys, migrate, admin <mobile number or email>, backup, restore [name], or rotate");
  process.exitCode = 1;
}
