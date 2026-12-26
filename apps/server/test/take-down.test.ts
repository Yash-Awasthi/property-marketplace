import { mkdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { asAccount, type Trx } from "../src/db.ts";
import { env } from "../src/env.ts";
import { stores } from "../src/files.ts";
import { processMedia } from "../src/processing.ts";
import {
  type AfterCommit,
  bringBackMedia,
  edge,
  endHidden,
  hideMedia,
  removeMedia,
  settleFiles,
} from "../src/take-down.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker, picture } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let staff: Client;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  [staff] = await make.reviewers();
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const run = async (work: (trx: Trx) => Promise<AfterCommit>) => (await asAccount(t.db, staff.id, work))();
const hide = (id: string) => run((trx) => hideMedia(trx, id, { by: staff.id, reason: "Shows a stranger" }));
const there = (path: string) =>
  stat(join(env.FILES_DIR, path)).then(
    () => true,
    () => false,
  );
const row = async (id: string) =>
  (
    await t.owner.query(
      "select state, rejected_reason, hidden_reason, hidden_by, hidden_until, variants from media where id = $1",
      [id],
    )
  ).rows[0];
const stored = async (who: Client) =>
  Number((await t.owner.query("select bytes from account_storage where account_id = $1", [who.id])).rows[0].bytes);

async function published(name: string) {
  const seller = await t.signIn(name);
  const made = await seller.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
  });
  const id = await make.photo(seller, made.body.id);
  const address = ((await row(id)).variants[0].url as string).replace("/v1", "");
  return { seller, id, address };
}

test("a hidden file is gone from its old address and can be brought back", async () => {
  const { seller, id, address } = await published("Hidden seller");
  const purge = vi.spyOn(edge, "purge");
  const before = await stored(seller);
  const shown = await t.client().get(address);
  expect(shown.status).toBe(200);
  expect(shown.headers["cache-control"]).toBe("public, max-age=86400, s-maxage=604800");

  await hide(id);
  expect((await t.client().get(address)).status).toBe(404);
  expect(purge).toHaveBeenCalledWith(expect.arrayContaining([`${env.SITE_URL}/v1${address}`]));
  expect(await there(`hidden/${id}`)).toBe(true);
  expect(await row(id)).toMatchObject({
    state: "rejected",
    rejected_reason: "hidden_by_staff",
    hidden_reason: "Shows a stranger",
    hidden_by: staff.id,
  });
  expect(await stored(seller)).toBeLessThan(before);
  const { rows } = await t.owner.query(
    "select 1 from notification where account_id = $1 and template = 'photo_hidden'",
    [seller.id],
  );
  expect(rows.length).toBeGreaterThan(0);

  await run((trx) => bringBackMedia(trx, id));
  expect((await t.client().get(address)).status).toBe(200);
  expect(await stored(seller)).toBe(before);
  purge.mockRestore();
});

test("when the move behind the answer fails, the saved job takes the picture off", async () => {
  const { id, address } = await published("Stopped seller");
  const move = vi.spyOn(stores.local, "move").mockRejectedValueOnce(new Error("the disk is away"));
  await hide(id);
  move.mockRestore();
  expect((await t.client().get(address)).status).toBe(200);

  const { rows } = await t.owner.query(
    "select data from pgboss.job where name = 'files.settle' and data ->> 'mediaId' = $1",
    [id],
  );
  expect(rows).toHaveLength(1);
  await settleFiles(make.worker, rows[0].data);
  expect((await t.client().get(address)).status).toBe(404);
});

test("after the time limit a hidden file is deleted and cannot come back", async () => {
  const { id } = await published("Late seller");
  await hide(id);
  await endHidden(make.worker);
  expect(await there(`hidden/${id}`)).toBe(true);
  await t.owner.query("update media set hidden_until = now() - interval '1 minute' where id = $1", [id]);
  await expect(run((trx) => bringBackMedia(trx, id))).rejects.toMatchObject({ code: "WRONG_STEP" });
  await endHidden(make.worker);
  expect(await there(`hidden/${id}`)).toBe(false);
  expect(await row(id)).toMatchObject({ rejected_reason: "removed", hidden_until: null });
});

test("removing for good takes every file and the bytes", async () => {
  const { seller, id, address } = await published("Removing seller");
  await run((trx) => removeMedia(trx, id));
  expect((await t.client().get(address)).status).toBe(404);
  for (const folder of ["public", "hidden", "held", "incoming"]) expect(await there(`${folder}/${id}`)).toBe(false);
  expect(await stored(seller)).toBe(0);
});

test("under a hold the file is kept aside instead", async () => {
  const { seller, id } = await published("Held seller");
  const order = await staff.post("/staff/orders", {
    kind: "court",
    authority: "District Court, Raipur",
    reference: "Case 1 of 2027",
    demand: "Keep the records",
    subjectType: "account",
    subjectId: seller.id,
    receivedAt: new Date().toISOString(),
  });
  expect(order.status).toBe(201);
  await run((trx) => removeMedia(trx, id));
  expect(await there(`public/${id}`)).toBe(false);
  expect(await there(`held/${id}`)).toBe(true);
  expect((await row(id)).rejected_reason).toBe("kept_aside");
});

test.each(["deleted", "leaving"])("a picture whose seller %s while it was made does not stay public", async (how) => {
  const { seller, id } = await published(`Seller ${how} meanwhile`);
  const settle = async () => {
    const { rows } = await t.owner.query(
      "delete from pgboss.job where name = 'files.settle' and data ->> 'mediaId' = $1 returning data",
      [id],
    );
    for (const { data } of rows) await settleFiles(make.worker, data);
  };
  await t.owner.query("update media set state = 'checking', screening = null where id = $1", [id]);
  await mkdir(join(env.FILES_DIR, "incoming"), { recursive: true });
  await writeFile(join(env.FILES_DIR, "incoming", id), await picture());
  const { put } = stores.local;
  const save = vi.spyOn(stores.local, "put").mockImplementationOnce(async (...file) => {
    await put(...file);
    // The files are looked for now, before the larger sizes are saved.
    if (how === "deleted") await run((trx) => removeMedia(trx, id));
    else await t.owner.query("update account set delete_after = now() + interval '1 day' where id = $1", [seller.id]);
    await settle();
  });
  await processMedia(make.worker, id);
  save.mockRestore();
  await settle();
  expect(await there(`public/${id}`)).toBe(false);
  expect(await there(`leaving/${id}`)).toBe(how === "leaving");
});
