import { createCipheriv, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterEach, expect, test, vi } from "vitest";
import { migrate } from "../src/migrate.ts";
import { PORT } from "./setup.ts";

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

test("rotate writes again one row of every kind that holds a secret", { timeout: 60_000 }, async () => {
  const name = `keys_${randomBytes(4).toString("hex")}`;
  const url = (database: string) => `postgres://owner:dev-only@localhost:${PORT}/${database}`;
  const folder = await mkdtemp(join(tmpdir(), "marketplace-keys-"));
  const admin = new pg.Client({ connectionString: url("postgres") });
  await admin.connect();
  await admin.query(`create database ${name}`);
  const client = new pg.Client({ connectionString: url(name) });
  try {
    await migrate(url(name));
    await client.connect();
    const before = await withKeys(first);
    const secret = before.encrypt("kept secret");
    const hash = before.keyedHash("kept secret");
    const add = async (text: string, values: unknown[]) => (await client.query(text, values)).rows[0]?.id as string;
    const account = await add(
      `insert into account (display_name, phone_hash, phone_encrypted, email_hash, email_encrypted)
       values ('Asha', $1, $2, $1, $2) returning id`,
      [hash, secret],
    );
    const office = await add(
      "insert into organisation (name, kind, created_by) values ('Homes', 'builder', $1) returning id",
      [account],
    );
    await add("insert into nominee (account_id, name, relation, contact_encrypted) values ($1, 'N', 'son', $2)", [
      account,
      secret,
    ]);
    await add(
      `insert into professional (kind, name, licence, state_code, contact_encrypted)
       values ('lawyer', 'L', '1', 'CG', $1)`,
      [secret],
    );
    await add(
      `insert into contact_change (account_id, kind, new_hash, new_encrypted, code_hash, code_ends_at)
       values ($1, 'phone', $2, $3, $2, now())`,
      [account, hash, secret],
    );
    await add(
      `insert into partner_address (organisation_id, url, secret_encrypted, events, created_by)
       values ($1, 'https://office.example.com/events', $2, array['lead'], $3)`,
      [office, secret, account],
    );
    await add(
      `insert into organisation_sign_in (organisation_id, issuer, client_id, secret_encrypted, domain, created_by)
       values ($1, 'https://id.example.com', 'site', $2, 'example.com', $3)`,
      [office, secret, account],
    );
    await mkdir(join(folder, "private"), { recursive: true });
    await writeFile(join(folder, "private", "paper"), before.encryptFile(Buffer.from("a paper")));
    await writeFile(join(folder, "private", "copy"), before.encryptFile(Buffer.from("a copy")));
    await add(
      "insert into document (account_id, kind, storage_key, state) values ($1, 'title', 'private/paper', 'ready')",
      [account],
    );
    await add(
      "insert into data_request (account_id, kind, due_at, file_key) values ($1, 'download', now(), 'private/copy')",
      [account],
    );

    // Refused papers: one kept for a case, one of a person under an order, and one whose file is gone rightly.
    for (const paper of ["case", "held"])
      await writeFile(join(folder, "private", paper), before.encryptFile(Buffer.from(paper)));
    await add(
      `insert into document (account_id, kind, storage_key, state, held_for_case)
       values ($1, 'title', 'private/case', 'rejected', gen_random_uuid())`,
      [account],
    );
    const ordered = await add("insert into account (display_name, status) values ('Held', 'deleted') returning id", []);
    const order = await add(
      `insert into legal_order (kind, authority, reference, demand, subject_type, received_at, due_at, recorded_by)
       values ('court', 'Court', '1', 'Keep it', 'other', now(), now() + interval '3 hours', $1) returning id`,
      [account],
    );
    await add("insert into legal_hold (order_id, account_id) values ($1, $2)", [order, ordered]);
    await add(
      "insert into document (account_id, kind, storage_key, state) values ($1, 'title', 'private/held', 'rejected')",
      [ordered],
    );
    await add(
      "insert into document (account_id, kind, storage_key, state) values ($1, 'title', 'private/gone', 'rejected')",
      [account],
    );
    // Keys of offices: one from before, one that has ended, and one that needs no key of ours.
    for (const [shown, days] of [
      ["pk_123456", 1],
      ["pk_654321", 0],
      ["pk_1234567", 1],
    ] as const) {
      await add(
        `insert into partner_key (organisation_id, name, shown, key_hash, rights, created_by, created_at, ends_at)
         values ($1, 'K', $2, $3, '{leads.read}', $4, now() - interval '2 days', now() + make_interval(days => $5))`,
        [office, shown, randomBytes(32), account, days],
      );
    }

    vi.stubEnv("FILES_DIR", folder);
    const after = await withKeys(second, first, third, first);
    const { partnerKeysLeft, rotate } = await import("../src/rotate.ts");
    expect(await rotate(url(name))).toEqual({
      contacts: 7,
      papers: 4,
      missing: 0,
      unreadable: 0,
    });
    expect(await partnerKeysLeft(url(name))).toBe(1);

    const only = await withKeys(second, "", third);
    const { rows } = await client.query<{ data: Buffer }>(
      `select phone_encrypted as data from account where phone_hash is not null
       union all select email_encrypted from account where email_hash is not null
       union all select contact_encrypted from nominee union all select contact_encrypted from professional
       union all select new_encrypted from contact_change union all select secret_encrypted from partner_address
       union all select secret_encrypted from organisation_sign_in`,
    );
    expect(rows.map((row) => only.decrypt(row.data))).toEqual(Array(7).fill("kept secret"));
    const { rows: changes } = await client.query("select new_hash from contact_change");
    expect(changes[0].new_hash.equals(only.keyedHash("kept secret"))).toBe(true);
    for (const file of ["paper", "copy", "case", "held"]) {
      expect(after.needsNewKey(await readFile(join(folder, "private", file)))).toBe(false);
    }
  } finally {
    await client.end();
    await admin.query(`drop database ${name} with (force)`);
    await admin.end();
    await rm(folder, { recursive: true, force: true });
  }
});

test("a contact is found by its old and new hash", async () => {
  const before = (await withKeys(first, "", first)).keyedHash("a@b.in");
  const after = await withKeys(first, "", second, first);
  expect(after.keyedHash("a@b.in").equals(before)).toBe(false);
  expect(after.keyedHashes("a@b.in").some((hash) => hash.equals(before))).toBe(true);
});
