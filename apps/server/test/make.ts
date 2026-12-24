import { randomInt } from "node:crypto";
import sharp from "sharp";
import { connect } from "../src/db.ts";
import { env } from "../src/env.ts";
import { processDocument, processMedia } from "../src/processing.ts";
import type { Client, Test } from "./help.ts";

/** A picture nobody else has, so the check for copied photos stays quiet. */
export async function picture(width = 1200, height = 900): Promise<Buffer> {
  const noise = Buffer.from(Array.from({ length: 12 * 9 * 3 }, () => randomInt(256)));
  return sharp(noise, { raw: { width: 12, height: 9, channels: 3 } })
    .resize(width, height, { kernel: "cubic" })
    .jpeg()
    .toBuffer();
}

export const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");

export function maker(t: Test) {
  const worker = connect(env.WORKER_DATABASE_URL, 4);
  const places = new Map<string, { id: string; latitude: number; longitude: number }>();

  const place = async (name = "Shankar Nagar") => {
    if (!places.has(name)) {
      const { rows } = await t.owner.query("select id, latitude, longitude from locality where name_en = $1", [name]);
      places.set(name, rows[0]);
    }
    return places.get(name)!;
  };

  /** The next free spot on a 100 metre grid, so homes of other tests are never close enough to match. */
  const spot = async (name?: string) => {
    const at = await place(name);
    await t.owner.query("create sequence if not exists test_spot").catch(() => {});
    const { rows } = await t.owner.query("select nextval('test_spot')::int % 625 as cell");
    return {
      localityId: at.id,
      latitude: at.latitude + (Math.floor(rows[0].cell / 25) - 12) * 0.001,
      longitude: at.longitude + ((rows[0].cell % 25) - 12) * 0.001,
    };
  };

  const plot = async (khasra: string, more: object = {}) => ({
    type: "plot",
    ...(await spot()),
    typedAddress: "Near the water tank, Shankar Nagar, Raipur",
    pinCode: "492007",
    locationFrom: "map",
    area: { value: 1500, unit: "sqft" },
    identity: { khasra },
    ...more,
  });

  const home = async (more: object = {}) => ({
    type: "home",
    ...(await spot()),
    typedAddress: "Lane 4, Shankar Nagar, Raipur",
    pinCode: "492007",
    locationFrom: "map",
    area: { value: 1400, unit: "sqft" },
    bedrooms: 3,
    identity: { house: String(randomInt(1e9)), street: "Lane 4" },
    ...more,
  });

  async function upload(who: Client, table: "media" | "document", id: string, data: Buffer) {
    const sent = await who.patch(`/uploads/${table}/${id}`, data, { "upload-offset": "0" });
    if (sent.status !== 200) throw new Error(`upload failed: ${JSON.stringify(sent.body)}`);
    const done = await who.post(`/uploads/${table}/${id}/complete`);
    if (done.status !== 202) throw new Error(`complete failed: ${JSON.stringify(done.body)}`);
  }

  async function photo(who: Client, offerId: string, data?: Buffer, more: object = {}) {
    const file = data ?? (await picture());
    const made = await who.post(`/offers/${offerId}/media`, { kind: "photo", bytes: file.length, ...more });
    await upload(who, "media", made.body.id, file);
    await processMedia(worker, made.body.id);
    return made.body.id as string;
  }

  async function document(who: Client, kind = "title", data = PDF) {
    const made = await who.post("/documents", { kind, bytes: data.length });
    await upload(who, "document", made.body.id, data);
    await processDocument(worker, made.body.id);
    return made.body.id as string;
  }

  const PAPER: Record<string, string> = {
    identity: "identity",
    rera_agent: "rera_certificate",
    rera_project: "rera_certificate",
    business: "business_registration",
  };

  async function staffMember(role: "reviewer" | "support" | "admin", name = `Staff ${role}`) {
    const person = await t.signIn(name);
    await t.makeStaff(person.id, role);
    return person;
  }

  /** As if this person's sessions had been started with a passkey. */
  const passkeySession = (who: Client) =>
    t.owner.query("update session set with_passkey = true where account_id = $1", [who.id]);

  let staffPair: [Client, Client] | undefined;
  /** Two reviewers, because some actions need both. */
  const reviewers = async () => {
    if (!staffPair) {
      staffPair = [await staffMember("reviewer", "Reviewer One"), await staffMember("reviewer", "Reviewer Two")];
      if (env.STAFF_PASSKEY === "on") for (const person of staffPair) await passkeySession(person);
    }
    return staffPair;
  };

  async function verify(who: Client, kind = "identity") {
    const [reviewer] = await reviewers();
    const made = await who.post("/me/verifications", { kind, documentId: await document(who, PAPER[kind]) });
    await reviewer.post(`/staff/verifications/${made.body.id}/decision`, { result: "passed", reason: "Papers match" });
  }

  const SALE = { pricePaise: 45_00_000_00, tribalLand: "no", description: "Quiet lane, clear title." };
  const RENT = {
    pricePaise: 20_000_00,
    depositPaise: 40_000_00,
    maintenancePaise: 1_000_00,
    brokeragePaise: 0,
    availableFrom: "2027-01-15",
    noticePeriodDays: 30,
    tribalLand: "no",
    description: "Sunny rooms on the first floor.",
  };

  /** Takes an offer from nothing to live, the way a seller and a reviewer would. */
  async function live(
    who: Client,
    options: { intent?: "sale" | "rent"; role?: string; property?: object; propertyId?: string; terms?: object } = {},
  ) {
    const [reviewer] = await reviewers();
    const intent = options.intent ?? "sale";
    const property = options.propertyId ? undefined : (options.property ?? (await home()));
    const made = await who.post("/offers", {
      intent,
      sellerRole: options.role ?? "owner",
      ...(property ? { property } : { propertyId: options.propertyId }),
      terms: { ...(intent === "sale" ? SALE : RENT), ...options.terms },
    });
    if (made.status !== 201) throw new Error(`offer refused: ${JSON.stringify(made.body)}`);
    const offerId = made.body.id as string;
    await verify(who);
    for (let i = 0; i < 3; i++) await photo(who, offerId);
    const paper = await who.post(`/offers/${offerId}/authority`, { kind: "title", documentId: await document(who) });
    const sent = await who.post(`/offers/${offerId}/submit`);
    if (sent.status !== 200) throw new Error(`submit refused: ${JSON.stringify(sent.body)}`);
    const decided = await reviewer.post(`/staff/authority/${paper.body.id}/decision`, {
      result: "passed",
      reason: "Deed matches",
    });
    if (
      sent.body.checks.some(
        (check: { kind: string; result: string }) => check.kind === "live_video" && check.result !== "passed",
      )
    ) {
      await passVideo(who, offerId);
    }
    return { offerId, propertyId: made.body.propertyId as string, status: decided.body.status as string };
  }

  async function passVideo(who: Client, offerId: string) {
    const [reviewer] = await reviewers();
    const at = new Date(Date.now() + 3_600_000).toISOString();
    const video = await who.post(`/offers/${offerId}/live-video`, { at });
    return reviewer.post(`/staff/live-video/${video.body.id}/complete`, {
      result: "passed",
      reason: "Seller walked the whole boundary",
      checklist: {
        sellerFaceMatchesIdentity: true,
        placeMatchesPin: true,
        boundaryShown: true,
        nobodyElseInPossession: true,
      },
    });
  }

  const must = (reply: { status: number; body: unknown }) => {
    if (reply.status >= 300) throw new Error(`refused: ${JSON.stringify(reply.body)}`);
    return reply;
  };
  const WHY = "Made by a test";

  /** A signed-in person brought to a state the way staff or the person would. Two states end the session. */
  async function account(state: "active" | "restricted" | "suspended" | "deleted") {
    const who = await t.signIn(`${state} person`);
    if (state === "deleted") must(await who.post("/me/data-requests", { kind: "delete" }));
    if (state === "restricted" || state === "suspended") {
      const [first, second] = await reviewers();
      const action = state === "restricted" ? "restrict" : "suspend";
      const asked = must(await first.post(`/staff/accounts/${who.id}/action`, { action, reason: WHY }));
      if (state === "suspended") {
        must(await second.post(`/staff/approvals/${(asked.body as { id: string }).id}`, { decision: "approved" }));
      }
    }
    return who;
  }

  /** Two people who both prove they own one property, which freezes it. */
  async function frozenProperty() {
    const owner = await t.signIn("First owner");
    const rival = await t.signIn("Rival owner");
    const first = await live(owner);
    const second = await live(rival, { propertyId: first.propertyId });
    return { propertyId: first.propertyId, offerId: first.offerId, rivalOfferId: second.offerId, owner, rival };
  }

  async function removedOffer() {
    const seller = await t.signIn("Removed seller");
    const made = await live(seller);
    const [reviewer] = await reviewers();
    must(await reviewer.post(`/staff/offers/${made.offerId}/decision`, { action: "remove", reason: WHY }));
    return { offerId: made.offerId, propertyId: made.propertyId, seller };
  }

  return {
    account,
    frozenProperty,
    removedOffer,
    staffMember,
    passkeySession,
    worker,
    place,
    spot,
    plot,
    home,
    photo,
    document,
    upload,
    reviewers,
    verify,
    live,
    passVideo,
    SALE,
    RENT,
    stop: () => worker.destroy(),
  };
}
