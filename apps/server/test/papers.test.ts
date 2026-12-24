import sharp from "sharp";
import { afterAll, beforeAll, expect, test } from "vitest";
import { deleteOldChats, findSignals } from "../src/clock.ts";
import { processDocument, processMedia } from "../src/processing.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker, PDF, picture } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let seller: Client;
let offerId: string;
let propertyId: string;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  seller = await t.signIn("Papers Seller");
  await make.verify(seller);
  ({ offerId, propertyId } = await make.live(seller));
});
afterAll(async () => {
  await make.worker.destroy();
  await t.stop();
});

const startChat = async (buyer: Client) => {
  const chat = await buyer.post(`/offers/${offerId}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Is it available?" },
  });
  return chat.body.id as string;
};
async function chatFile(who: Client, data: Buffer) {
  const made = await who.post("/documents", { kind: "chat", bytes: data.length });
  await make.upload(who, "document", made.body.id, data);
  await processDocument(make.worker, made.body.id);
  return made.body.id as string;
}

test("a file sent in a chat opens only for its two members, without the place it was taken", async () => {
  const buyer = await t.signIn("File Buyer");
  const outsider = await t.signIn("File Outsider");
  const chat = await startChat(buyer);
  const photo = await sharp(await picture())
    .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "21/1 15/1 0/1" } })
    .jpeg()
    .toBuffer();
  const documentId = await chatFile(seller, photo);
  expect((await buyer.get(`/documents/${documentId}/link`)).status).toBe(404);

  const message = { id: crypto.randomUUID(), body: "deed.jpg", documentId };
  expect((await seller.post(`/conversations/${chat}/messages`, message)).body.warning).toBe("file");
  expect((await outsider.get(`/documents/${documentId}/link`)).status).toBe(404);
  const link = await buyer.get(`/documents/${documentId}/link`);
  expect(link.status).toBe(200);
  const file = await buyer.get(link.body.url.replace("/v1", ""));
  expect((await sharp(file.body).metadata()).exif).toBeUndefined();
  // The link belongs to the person it was made for.
  expect((await outsider.get(link.body.url.replace("/v1", ""))).status).toBeGreaterThanOrEqual(400);
});

test("nobody can reach another person's paper by naming it in a message", async () => {
  const attacker = await t.signIn("Attacker");
  const chat = await startChat(attacker);
  const deed = await make.document(seller);
  const direct = { id: crypto.randomUUID(), body: "x", documentId: deed };
  expect((await attacker.post(`/conversations/${chat}/messages`, direct)).status).toBe(404);
  // Even a row written past the program's own check opens nothing.
  await t.owner.query(
    `insert into message (conversation_id, sequence, id, sender_id, kind, body, details)
     select $1, last_sequence + 1, gen_random_uuid(), $2, 'document', 'x', jsonb_build_object('documentId', $3::text) from conversation where id = $1`,
    [chat, attacker.id, deed],
  );
  expect((await attacker.get(`/documents/${deed}/link`)).status).toBe(404);
  await t.owner.query("update document set kind = 'chat' where id = $1", [deed]);
  expect((await attacker.get(`/documents/${deed}/link`)).status).toBe(404);
});

test("checklist papers are reviewed, and buyers see only their state", async () => {
  const [reviewer] = await make.reviewers();
  const documentId = await make.document(seller, "checklist");
  expect((await seller.post(`/offers/${offerId}/papers`, { kind: "no_such", documentId })).status).toBe(404);
  const paper = await seller.post(`/offers/${offerId}/papers`, { kind: "tax_receipt", documentId });
  expect(paper.status).toBe(201);
  const shown = async () =>
    (await t.client().get(`/properties/${propertyId}`)).body.sellers.find(
      (row: { offerId: string }) => row.offerId === offerId,
    ).papers;
  expect(await shown()).toEqual([{ kind: "tax_receipt", result: "pending" }]);
  const decision = { result: "passed", reason: "Receipt for this year" };
  expect((await seller.post(`/staff/papers/${paper.body.id}/decision`, decision)).status).toBe(403);
  expect((await reviewer!.post(`/staff/papers/${paper.body.id}/decision`, decision)).status).toBe(200);
  expect(await shown()).toEqual([{ kind: "tax_receipt", result: "passed" }]);
  expect((await reviewer!.post(`/staff/papers/${paper.body.id}/decision`, decision)).body.code).toBe("WRONG_STEP");
  const own = await seller.get(`/offers/${offerId}`);
  expect(own.body.checklist.find((row: { kind: string }) => row.kind === "tax_receipt").result).toBe("passed");
});

test("staff photos from a visit carry a date and staff number, and the seller cannot change them", async () => {
  const [reviewer] = await make.reviewers();
  const at = new Date(Date.now() + 3_600_000).toISOString();
  const visit = await seller.post(`/offers/${offerId}/site-visits`, { at });
  const data = await picture();
  expect((await seller.post(`/staff/site-visits/${visit.body.id}/photos`, { bytes: data.length })).status).toBe(403);
  const made = await reviewer!.post(`/staff/site-visits/${visit.body.id}/photos`, { bytes: data.length });
  await make.upload(reviewer!, "media", made.body.id, data);
  await processMedia(make.worker, made.body.id);
  const { media } = (await t.client().get(`/properties/${propertyId}`)).body;
  const photo = media.find((item: { id: string }) => item.id === made.body.id);
  expect(photo.label).toMatch(/^Staff visit, .+ 20\d\d, staff [0-9a-f]{6}$/);
  expect((await seller.patch(`/media/${made.body.id}`, { label: "Mine" })).status).toBe(404);
  expect((await seller.delete(`/media/${made.body.id}`)).status).toBe(404);
});

test("unusual behaviour is shown to a reviewer once, and changes nothing by itself", async () => {
  const [reviewer] = await make.reviewers();
  const twin = await t.signIn("Twin One");
  const other = await t.signIn("Twin Two");
  const same = Buffer.concat([PDF, Buffer.from(`\n%${crypto.randomUUID()}`)]);
  await make.document(twin, "title", same);
  await make.document(other, "title", same);
  await t.owner.query(
    `insert into locality_price (locality_id, month, type, intent, record_count, median_paise_per_sqft)
     select p.locality_id, date_trunc('month', now() at time zone 'Asia/Kolkata')::date, p.type, o.intent, 20, round(o.price_paise / p.area_sqft * 10)
     from offer o join property p on p.id = o.property_id where o.id = $1
     on conflict (locality_id, month, type, intent) do update set record_count = 20, median_paise_per_sqft = excluded.median_paise_per_sqft`,
    [offerId],
  );
  await findSignals(make.worker);
  await findSignals(make.worker);
  const items = (await reviewer!.get("/staff/queues/signals")).body.items as Record<string, unknown>[];
  expect(items.filter((item) => item.kind === "same_paper" && item.accountId === twin.id)).toHaveLength(1);
  const odd = items.filter((item) => item.kind === "odd_price" && item.offerId === offerId);
  expect(odd).toHaveLength(1);
  expect((await seller.get(`/offers/${offerId}`)).body.status).toBe("live");
  const seen = { reason: "Family sale, price confirmed" };
  expect((await reviewer!.post(`/staff/signals/${odd[0]!.id}/decision`, seen)).status).toBe(200);
  expect((await reviewer!.post(`/staff/signals/${odd[0]!.id}/decision`, seen)).body.code).toBe("WRONG_STEP");
});

test("chats end a year after the last message, but not while a report is open", async () => {
  const buyer = await t.signIn("Old Chat Buyer");
  const chat = await startChat(buyer);
  await t.owner.query("update message set sent_at = now() - interval '13 months' where conversation_id = $1", [chat]);
  await t.owner.query(
    `insert into complaint (category, subject_type, description, conversation_id, acknowledge_by, resolve_by)
     values ('fraud', 'message', 'Still open', $1, now(), now())`,
    [chat],
  );
  const left = async () =>
    (await t.owner.query("select 1 from message where conversation_id = $1", [chat])).rowCount as number;
  await deleteOldChats(make.worker);
  expect(await left()).toBe(1);
  await t.owner.query(
    "update complaint set resolved_at = now() - interval '14 months', outcome = 'upheld' where conversation_id = $1",
    [chat],
  );
  await deleteOldChats(make.worker);
  expect(await left()).toBe(0);
});
