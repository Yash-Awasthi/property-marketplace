import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { asRequest, asSystem } from "../src/acting.ts";
import { asAccount, type Db, sql, type Trx } from "../src/db.ts";
import { startTest, type Test } from "./help.ts";
import { fillTables, STAFF, STRANGER, tablesByKind, VICTIM } from "./row-rules.ts";

let t: Test;
beforeAll(async () => {
  t = await startTest();
});
afterAll(() => t.stop());

test("every table is public, private or for staff, and nothing else is accepted", async () => {
  const kinds = await tablesByKind(t.owner);
  expect(kinds.filter(({ kind }) => !["public", "private", "staff"].includes(kind))).toEqual([]);
  expect(kinds.filter(({ kind, rules }) => (kind === "public") === rules).map(({ name }) => name)).toEqual([]);
});

/** Tables that only the program itself reads. Staff see what comes of them elsewhere. */
const PROGRAM = ["banned_contact", "payment_notice", "property_viewer", "rate_limit", "search_change", "sign_in_code"];

test("a stranger cannot read, change or delete a row of any private table", { timeout: 60_000 }, async () => {
  const owner = await t.owner.connect();
  await owner.query("begin");
  try {
    const rows = await fillTables(owner);
    const as = async (id: string) => {
      await owner.query("set local role marketplace_app");
      await owner.query("select set_config('app.account_id', $1, true)", [id]);
    };
    /** How many rows the statement reached. A right that the program does not have reaches none. */
    const reached = async (text: string) => {
      await owner.query("savepoint attempt");
      try {
        return (await owner.query(text)).rowCount;
      } catch (error) {
        if (!/permission denied|row-level security/.test((error as Error).message)) throw error;
        return 0;
      } finally {
        await owner.query("rollback to savepoint attempt");
      }
    };
    const wrong: string[] = [];
    for (const { name, kind, where, column } of rows) {
      const read = `select 1 from ${name} where ${where}`;
      await as(STRANGER);
      if (await reached(read)) wrong.push(`${name}: read`);
      if (await reached(`update ${name} set ${column} = ${column} where ${where}`)) wrong.push(`${name}: changed`);
      if (await reached(`delete from ${name} where ${where}`)) wrong.push(`${name}: deleted`);
      await as("");
      if (await reached(read)) wrong.push(`${name}: read by a visitor`);
      // The rules must not hide a row from those it is for.
      await as(kind === "private" ? VICTIM : STAFF);
      if (!PROGRAM.includes(name) && !(await reached(read))) wrong.push(`${name}: hidden from those it is for`);
      await owner.query("reset role");
    }
    expect(wrong).toEqual([]);
  } finally {
    await owner.query("rollback");
    owner.release();
  }
});

const told = async (db: Db) => {
  const { rows } = await sql<{ id: string | null; system: boolean }>`
    select current_account() as id, acting_system() as system`.execute(db);
  return rows[0];
};

test("each query knows for whom it runs, also when many run together", async () => {
  const people = Array.from({ length: 30 }, () => randomUUID());
  const answers = await Promise.all(
    people.map((id) =>
      asAccount(t.db, id, async (trx) => ({
        together: await Promise.all([told(trx), asSystem(() => told(trx))]),
        after: await told(trx),
      })),
    ),
  );
  for (const [at, { together, after }] of answers.entries()) {
    const id = people[at];
    expect(together).toEqual([
      { id, system: false },
      { id, system: true },
    ]);
    expect(after).toEqual({ id, system: false });
  }
  expect(await asRequest(() => told(t.db))).toEqual({ id: null, system: false });
});

test("a query that fails leaves nothing behind for the next one on its connection", async () => {
  const failing = asAccount(t.db, randomUUID(), (trx) => asSystem(() => sql`select 1 / 0`.execute(trx)));
  await expect(failing).rejects.toThrow("division by zero");
  const next = await Promise.all(Array.from({ length: 25 }, () => told(t.db)));
  for (const row of next) expect(row).toEqual({ id: null, system: false });
});

test("a person cannot give themself the answer of a check, and the program can", async () => {
  const person = await t.signIn("Would pass");
  const { rows } = await t.owner.query(
    "insert into verification (account_id, kind, provider) values ($1, 'identity', 'staff') returning id",
    [person.id],
  );
  const pass = (trx: Trx) => sql`update verification set level = 'clear' where id = ${rows[0].id}`.execute(trx);
  await expect(asAccount(t.db, person.id, pass)).rejects.toThrow("a person does not decide this in verification");
  const { numAffectedRows } = await asAccount(t.db, person.id, (trx) => asSystem(() => pass(trx)));
  expect(numAffectedRows).toBe(1n);
});
