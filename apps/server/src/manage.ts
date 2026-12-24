import { randomBytes } from "node:crypto";
import pg from "pg";
import * as webpush from "web-push";
import { keyedHash } from "./crypto.ts";
import { prepareJobs } from "./jobs.ts";
import { migrate } from "./migrate.ts";
import { contact } from "./modules/identity.ts";
import { seed } from "./seed.ts";

/** Work done by a person at the server: `pnpm manage keys`, `pnpm manage migrate`, `pnpm manage admin 9XXXXXXXXX`. */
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
  console.error("Use: keys, migrate, or admin <mobile number or email>");
  process.exitCode = 1;
}
