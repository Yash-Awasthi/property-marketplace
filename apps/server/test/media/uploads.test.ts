import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { disk, load, remove, withOwnCopy, writePart } from "../../src/files.ts";
import { tourAddress } from "../../src/modules/media.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker, picture } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let seller: Client;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  seller = await t.signIn("Media seller");
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const draft = async () => {
  const made = await seller.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
  });
  return made.body.id as string;
};

test("an upload goes on from where the connection dropped", async () => {
  const offerId = await draft();
  const file = await picture();
  const { id } = (await seller.post(`/offers/${offerId}/media`, { kind: "photo", bytes: file.length })).body;
  const path = `/uploads/media/${id}`;
  const half = Math.floor(file.length / 2);
  await seller.patch(path, file.subarray(0, half), { "upload-offset": "0" });
  expect((await seller.post(`${path}/complete`)).body.code).toBe("WRONG_STEP");
  expect((await seller.get(path)).body.offset).toBe(half);
  const again = await seller.patch(path, file, { "upload-offset": "0" });
  expect(again).toMatchObject({ status: 409, body: { code: "UPLOAD_OFFSET", offset: half } });
  const rest = await seller.patch(path, file.subarray(half), { "upload-offset": String(half) });
  expect(rest.body.offset).toBe(file.length);
  expect((await seller.post(`${path}/complete`)).status).toBe(202);
  const other = await t.signIn("Not the seller");
  expect((await other.get(path)).status).toBe(404);
});

test("more bytes than promised are refused", async () => {
  const offerId = await draft();
  const { id } = (await seller.post(`/offers/${offerId}/media`, { kind: "photo", bytes: 100 })).body;
  const reply = await seller.patch(`/uploads/media/${id}`, Buffer.alloc(200), { "upload-offset": "0" });
  expect(reply.body.code).toBe("FILE_REFUSED");
  const huge = await seller.post(`/offers/${offerId}/media`, { kind: "photo", bytes: 26 * 2 ** 20 });
  expect(huge.body.code).toBe("FILE_REFUSED");
});

const stored = async (who: Client) =>
  Number(
    (await t.owner.query("select bytes from account_storage where account_id = $1", [who.id])).rows[0]?.bytes ?? 0,
  );
const fill = (who: Client, bytes: number) =>
  t.owner.query(
    "insert into document (account_id, kind, bytes, storage_key, state) values ($1, 'other', $2, $3, 'ready')",
    [who.id, bytes, `private/${crypto.randomUUID()}`],
  );
const paper = (who: Client, bytes = 1000) => who.post("/documents", { kind: "other", bytes });

test("the stored bytes are right after upload, refusal and removal", async () => {
  const owner = await t.signIn("Counted seller");
  const made = await owner.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
  });
  const offerId = made.body.id as string;
  const file = await picture();
  const kept = await make.photo(owner, offerId, file);
  expect(await stored(owner)).toBe(file.length);

  const huge = await owner.post(`/offers/${offerId}/media`, { kind: "photo", bytes: 26 * 2 ** 20 });
  expect(huge.body.code).toBe("FILE_REFUSED");
  expect(await stored(owner)).toBe(file.length);
  // Refused by the worker: the next upload counts again.
  const junk = Buffer.from("not a picture at all");
  await make.photo(owner, offerId, junk);
  const next = await owner.post(`/offers/${offerId}/media`, { kind: "photo", bytes: 100 });
  expect(await stored(owner)).toBe(file.length + 100);

  await owner.delete(`/media/${next.body.id}`);
  await owner.delete(`/media/${kept}`);
  expect(await stored(owner)).toBe(0);
});

test("an account holds 3 GB, more after an identity check, and 1 GB a day", async () => {
  const person = await t.signIn("Full account");
  await fill(person, 3 * 2 ** 30 - 500);
  expect((await paper(person)).body.code).toBe("ACCOUNT_FULL");
  await make.verify(person);
  expect((await paper(person)).status).toBe(201);
  await t.owner.query("update account_storage set day_bytes = $2 where account_id = $1", [person.id, 2 ** 30]);
  expect((await paper(person)).body.code).toBe("TOO_MANY");
  await t.owner.query("update account_storage set day = current_date - 1 where account_id = $1", [person.id]);
  expect((await paper(person)).status).toBe(201);
});

test("a video may be 300 MB", async () => {
  const offerId = await draft();
  const ask = (bytes: number) => seller.post(`/offers/${offerId}/media`, { kind: "video", bytes });
  expect((await ask(300 * 2 ** 20 + 1)).body.code).toBe("FILE_REFUSED");
});

test("a nearly full disk stops new uploads and tells the administrators once", async () => {
  const admin = await t.signIn("Disk admin");
  await t.makeStaff(admin.id, "admin");
  const offerId = await draft();
  const full = vi.spyOn(disk, "freeShare").mockResolvedValue(0.1);
  try {
    expect((await seller.post(`/offers/${offerId}/media`, { kind: "photo", bytes: 100 })).status).toBe(503);
    expect((await paper(seller)).body.code).toBe("TRY_LATER");
  } finally {
    full.mockRestore();
  }
  const { rows } = await t.owner.query(
    "select channel from notification where account_id = $1 and template = 'disk_low'",
    [admin.id],
  );
  expect(rows.length).toBeGreaterThan(0);
  expect(new Set(rows.map((row) => row.channel)).size).toBe(rows.length);
});

test("a disk fault asks the browser to wait, and the upload goes on later", async () => {
  const offerId = await draft();
  const file = await picture();
  const { id } = (await seller.post(`/offers/${offerId}/media`, { kind: "photo", bytes: file.length })).body;
  const path = `/uploads/media/${id}`;
  const broken = vi.spyOn(disk, "write").mockRejectedValue(Object.assign(new Error("full"), { code: "ENOSPC" }));
  try {
    const reply = await seller.patch(path, file, { "upload-offset": "0" });
    expect(reply).toMatchObject({ status: 503, body: { code: "TRY_LATER" } });
    expect(reply.headers["retry-after"]).toBe("60");
  } finally {
    broken.mockRestore();
  }
  expect((await seller.get(path)).body.offset).toBe(0);
  expect((await seller.patch(path, file, { "upload-offset": "0" })).body.offset).toBe(file.length);
});

test("bytes that came before a dropped connection are counted", async () => {
  const dropping = (parts: string[]) =>
    Readable.from(
      (async function* () {
        for (const part of parts) yield Buffer.from(part);
        throw new Error("aborted");
      })(),
    );
  const key = `incoming/${crypto.randomUUID()}`;
  expect(await writePart(key, 0, dropping([]), 100)).toBe(0);
  expect(await writePart(key, 0, dropping(["abc"]), 100)).toBe(3);
  expect(await writePart(key, 3, dropping(["de", "f"]), 100)).toBe(6);
  expect((await load(key)).toString()).toBe("abcdef");
  await remove(key);
});

test("a slow sender that was overtaken writes nothing more, and checks read a copy of their own", async () => {
  const key = `incoming/${crypto.randomUUID()}`;
  let go = () => {};
  const waits = new Promise<void>((done) => {
    go = done;
  });
  const slow = Readable.from(
    (async function* () {
      yield Buffer.from("bad ");
      await waits;
      yield Buffer.from("bytes");
    })(),
  );
  const first = writePart(key, 0, slow, 100);
  await expect.poll(() => load(key).then(String, () => "")).toBe("bad ");
  expect(await writePart(key, 0, Readable.from([Buffer.from("good bytes")]), 100)).toBe(10);
  await withOwnCopy(key, async (path) => {
    go();
    expect(await first).toBe(4);
    await writePart(key, 0, Readable.from([Buffer.from("later")]), 100);
    expect((await readFile(path)).toString()).toBe("good bytes");
  });
  await remove(key);
  // As before, a file that is not stored gives a path with nothing there.
  await withOwnCopy(key, async (path) => expect(existsSync(path)).toBe(false));
});

test("the order of photos is saved as one list", async () => {
  const offerId = await draft();
  const ids = [await make.photo(seller, offerId), await make.photo(seller, offerId)];
  const path = `/offers/${offerId}/media/order`;
  expect((await seller.put(path, { ids: [ids[0]] })).status).toBe(400);
  expect((await seller.put(path, { ids: [ids[0], ids[0]] })).status).toBe(400);
  expect((await seller.put(path, { ids: [ids[1], ids[0]] })).status).toBe(200);
  const { rows } = await t.owner.query("select id from media where offer_id = $1 order by position", [offerId]);
  expect(rows.map((row) => row.id)).toEqual([ids[1], ids[0]]);
});

test("the seller cannot take away a mark for editing that we set", async () => {
  const offerId = await draft();
  const id = await make.photo(seller, offerId);
  await t.owner.query("update media set altered = true, altered_found = true where id = $1", [id]);
  expect((await seller.patch(`/media/${id}`, { altered: false })).body.altered).toBe(true);
  const plain = await make.photo(seller, offerId);
  expect((await seller.patch(`/media/${plain}`, {})).status).toBe(400);
});

test("a phone number in the label of a photo takes the listing out of public view", async () => {
  const person = await t.signIn("Labelling seller");
  const { offerId, status } = await make.live(person);
  expect(status).toBe("live");
  const { media } = (await person.get(`/offers/${offerId}`)).body;
  expect((await person.patch(`/media/${media[0].id}`, { label: "Call 98261 98261" })).status).toBe(200);
  expect(await make.statusOf(offerId)).toBe("checking");
});

test("an identity upload says how an Aadhaar card must be", async () => {
  const reply = await seller.post("/documents", { kind: "identity", bytes: 100 });
  expect(reply.body.notice).toMatch(/Aadhaar/);
  expect((await paper(seller)).body).not.toHaveProperty("notice");
});

test("a registration needs its number, and another paper or number makes a new case", async () => {
  const person = await t.signIn("Registering broker");
  const first = await make.document(person, "rera_certificate");
  const send = (documentId: string, reference?: string) =>
    person.post("/me/verifications", { kind: "rera_agent", documentId, reference });
  expect((await send(first)).body.problems.reference.code).toBe("needed");
  const one = (await send(first, "A-123")).body.id;
  expect((await send(first, "A-123")).body.id).toBe(one);
  const renumbered = (await send(first, "A-124")).body.id;
  expect(renumbered).not.toBe(one);
  const [reviewer] = await make.reviewers();
  const late = await reviewer.post(`/staff/verifications/${one}/decision`, {
    result: "passed",
    reason: "Papers match",
    expiresOn: "2030-01-01",
  });
  expect(late.body.code).toBe("PAPER_CHANGED");
  const two = (await send(await make.document(person, "rera_certificate"), "A-124")).body.id;
  expect([one, renumbered]).not.toContain(two);
  const { rows } = await t.owner.query("select result, reference, document_id from verification where id = $1", [one]);
  expect(rows[0]).toEqual({ result: "expired", reference: "A-123", document_id: first });
});

test("a paper comes back as it was sent, and a reviewer gets pictures of its pages", async () => {
  const person = await t.signIn("Paper owner");
  const sent = Buffer.from(
    "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF",
  );
  const documentId = await make.document(person, "identity", sent);
  const path = (url: string) => url.replace("/v1", "");
  const own = (await person.get(`/documents/${documentId}/link`)).body;
  expect(own).not.toHaveProperty("pages");
  expect(Buffer.from((await person.get(path(own.url))).body).equals(sent)).toBe(true);

  await person.post("/me/verifications", { kind: "identity", documentId });
  const [reviewer] = await make.reviewers();
  await reviewer.post("/staff/access", { subjectType: "document", subjectId: documentId, reason: "Waiting check" });
  const { pages } = (await reviewer.get(`/documents/${documentId}/link`)).body;
  expect(pages).toHaveLength(1);
  const picture = await reviewer.get(path(pages[0]));
  expect(picture.headers["content-type"]).toBe("image/png");
  expect((await reviewer.get(path(pages[0]).replace("/pages/1", "/pages/2"))).status).toBe(404);
});

test("only known tour sites can be embedded", () => {
  expect(tourAddress("https://my.matterport.com/show/?m=abcDEF12345&x=1")).toBe(
    "https://my.matterport.com/show/?m=abcDEF12345",
  );
  expect(tourAddress("https://youtu.be/dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  expect(tourAddress("https://kuula.co/share/collection/7PXyz")).toBe("https://kuula.co/share/collection/7PXyz");
  for (const bad of [
    "https://evil.example/show/?m=abcDEF12345",
    "https://my.matterport.com.evil.example/show/?m=abcDEF12345",
    "javascript:alert(1)",
    "http://youtu.be/dQw4w9WgXcQ",
    'https://youtu.be/x"onload=',
    "",
  ]) {
    expect(tourAddress(bad), bad).toBeNull();
  }
});

test("a second card takes the place of one that still waits", async () => {
  const person = await t.signIn("Two cards");
  const send = async () => {
    const documentId = await make.document(person, "identity", await picture());
    return person.post("/me/verifications", { kind: "identity", documentId });
  };
  expect((await send()).status).toBe(201);
  expect((await send()).status).toBe(201);
  const { items } = (await person.get("/me/verifications")).body;
  expect(items.map((item: { result: string }) => item.result).sort()).toEqual(["expired", "pending"]);
});
