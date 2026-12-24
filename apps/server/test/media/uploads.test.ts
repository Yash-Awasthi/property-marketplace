import { afterAll, beforeAll, expect, test } from "vitest";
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
  const made = await seller.post("/offers", { intent: "sale", sellerRole: "owner", property: await make.home() });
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
