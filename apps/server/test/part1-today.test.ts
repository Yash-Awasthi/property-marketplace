import { afterAll, beforeAll, expect, test } from "vitest";
import { type Db, sql, type Trx } from "../src/db.ts";
import { today } from "../src/india.ts";
import { dayRoom } from "../src/modules/bulk-import/run.ts";
import { registrationsOf } from "../src/modules/projects/shared.ts";
import { startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

/** In one of the two the date differs from the one in India at any hour. */
const FAR = ["Etc/GMT+12", "Pacific/Kiritimati"];
const inZone = <T>(zone: string, run: (trx: Trx) => Promise<T>) =>
  (make.worker as Db).transaction().execute(async (trx) => {
    await sql`select set_config('timezone', ${zone}, true)`.execute(trx);
    return run(trx);
  });
const dateInIndia = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

test("the day is the one in India, wherever the clock of the database stands", async () => {
  for (const zone of FAR) {
    const { rows } = await inZone(zone, (trx) => sql<{ day: string }>`select ${today}::text as day`.execute(trx));
    expect(rows[0]!.day).toBe(dateInIndia());
  }
});

test("a registration ends with its last day in India", async () => {
  const builder = await t.signIn("Builder");
  const { offerId } = await make.live(builder);
  await t.owner.query(
    `insert into project_registration (offer_id, number, covers, ends_on)
     values ($1, 'ENDED', 'Tower A', $2::date - 1), ($1, 'LAST-DAY', 'Tower B', $2::date)`,
    [offerId, dateInIndia()],
  );
  for (const zone of FAR) {
    const rows = await inZone(zone, (trx) => registrationsOf(trx, offerId));
    expect(Object.fromEntries(rows.map((row) => [row.number, row.ended]))).toEqual({ ENDED: true, "LAST-DAY": false });
  }
});

test("the imports of a day are counted from midnight in India", async () => {
  const importer = await t.signIn("Importer");
  const { rows } = await t.owner.query(
    "insert into listing_import (account_id, file_name, file_hash, rows_total) values ($1, 'a.csv', 'x', 2) returning id",
    [importer.id],
  );
  const midnight = Date.parse(`${dateInIndia()}T00:00:00+05:30`);
  for (const [row, time] of [midnight - 1000, midnight].entries()) {
    await t.owner.query(
      "insert into listing_import_row (import_id, line, facts, state, done_at) values ($1, $2, '{}', 'made', $3)",
      [rows[0].id, row + 1, new Date(time)],
    );
  }
  for (const zone of FAR) {
    const { perDay, left } = await inZone(zone, (trx) => dayRoom(trx, importer.id));
    expect(perDay - left).toBe(1);
  }
});
