import { afterAll, beforeAll, expect, test } from "vitest";
import { warnOnCall } from "../src/clock.ts";
import { measureSystem } from "../src/metrics.ts";
import { mapsPerMonth } from "../src/settings.ts";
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

const MONTH = "'map:' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM')";
const used = (hits: number) =>
  t.owner.query(
    `insert into rate_limit (bucket, hits, resets_at) values (${MONTH}, $1, now() + interval '40 days')
     on conflict (bucket) do update set hits = excluded.hits`,
    [hits],
  );

test("maps are counted, warned about at 70% and closed when the budget is used up", async () => {
  const visitor = t.client();
  expect((await visitor.post("/map-loads")).body).toEqual({ open: true });
  expect((await measureSystem(t.db)).mapsThisMonth).toBe(1);

  const said: string[] = [];
  const hear = async () => {
    await t.owner.query("delete from system_run where name = 'alert'");
    said.length = 0;
    await warnOnCall(make.worker, async (_to, text) => void said.push(text), "+919000000099");
    return said.join().includes("maps of this month");
  };
  await used(mapsPerMonth * 0.7 - 1);
  expect(await hear()).toBe(false);
  await used(mapsPerMonth * 0.7);
  expect(await hear()).toBe(true);

  await used(mapsPerMonth);
  expect((await visitor.post("/map-loads")).body).toEqual({ open: false });
});
