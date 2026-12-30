import { recovered } from "./backup.ts";
import { env } from "./env.ts";
import { stores } from "./files.ts";

/** Run once after the database was recovered from its log: `node src/recovered.ts`. See docs/operations/recovery.md. */
const ownerUrl = process.env.OWNER_DATABASE_URL;
if (!ownerUrl || !env.BACKUP_DIR) throw new Error("Set OWNER_DATABASE_URL and BACKUP_DIR");
const found = await recovered({ ownerUrl, dir: env.BACKUP_DIR, filesDir: env.FILES_DIR, store: stores.remote });
for (const name of found.missing) console.error(`Named in the database but not stored: ${name}`);
console.log(`Last change replayed: ${found.replayed?.toISOString() ?? "not known, the server has restarted since"}`);
console.log(`Last recorded action: ${found.recorded?.toISOString() ?? "none"}`);
console.log(`Accounts deleted again: ${found.deletedAgain}. Files missing: ${found.missing.length}.`);
if (found.missing.length) process.exitCode = 2;
