import { randomInt } from "node:crypto";
import sharp from "sharp";
import { endAccounts } from "../src/account-end.ts";
import { connect } from "../src/db.ts";
import { env } from "../src/env.ts";
import { processDocument, processMedia } from "../src/processing.ts";
import { evaluateOffer } from "../src/publishing.ts";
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
    // In a schema of its own, because a backup takes everything that is in the public one.
    await t.owner.query("create schema if not exists test; create sequence if not exists test.spot").catch(() => {});
    const { rows } = await t.owner.query("select nextval('test.spot')::int % 625 as cell");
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

  async function document(who: Client, kind = "title", data: Buffer = PDF) {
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

  async function verify(
    who: Client,
    kind = "identity",
    reference = kind.startsWith("rera_") ? "TEST-0001" : undefined,
  ) {
    const [reviewer] = await reviewers();
    const made = await who.post("/me/verifications", {
      kind,
      documentId: await document(who, PAPER[kind]),
      ...(reference && { reference }),
    });
    await reviewer.post(`/staff/verifications/${made.body.id}/decision`, {
      result: "passed",
      reason: "Papers match",
      // A registration has no end of its own, so the reviewer gives it.
      ...(kind.startsWith("rera_") && {
        expiresOn: new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10),
      }),
    });
  }

  const SALE = {
    pricePaise: 45_00_000_00,
    brokeragePaise: 0,
    tribalLand: "no",
    ownership: { allAgree: "yes", ownerDied: "no", loan: "no", courtCase: "no" },
    description: "Quiet lane, clear title.",
  };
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

  const evaluate = (offerId: string) => worker.transaction().execute((trx) => evaluateOffer(trx, offerId));
  const statusOf = async (offerId: string) =>
    (await t.owner.query("select status::text from offer where id = $1", [offerId])).rows[0].status as string;

  /** A passed video check and a passed visit, as the live checks for land leave them. */
  async function passLand(offerId: string, days = 365) {
    const [reviewer] = await reviewers();
    await t.owner.query(
      `insert into live_video_check (offer_id, reviewer_id, completed_at, result, expires_at)
       values ($1, $2, now(), 'passed', now() + make_interval(days => $3))`,
      [offerId, reviewer.id, days],
    );
    await t.owner.query(
      `insert into site_visit (offer_id, staff_id, visited_at, latitude, longitude, result, expires_at)
       select o.id, $2, now(), p.latitude, p.longitude, 'passed', now() + make_interval(days => $3)
       from offer o join property p on p.id = o.property_id where o.id = $1`,
      [offerId, reviewer.id, days],
    );
    await evaluate(offerId);
  }

  async function paper(who: Client, offerId: string, kind = "title") {
    const made = await who.post(`/offers/${offerId}/authority`, { kind, documentId: await document(who) });
    return must(made).body as { id: string };
  }
  async function decidePaper(id: string, result = "passed") {
    const [reviewer] = await reviewers();
    const { rows } = await t.owner.query("select kind from authority where id = $1", [id]);
    // Only a power of attorney must have an end.
    const expiresOn = new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);
    const ends = rows[0].kind === "power_of_attorney" && result === "passed";
    const body = { result, reason: "Deed read", ...(ends && { expiresOn }) };
    return must(await reviewer.post(`/staff/authority/${id}/decision`, body));
  }

  /** A decision on one check, about the case as it stands now. */
  async function decideCheck(offerId: string, check: string, result = "passed", reason = "Looked at it") {
    const [reviewer] = await reviewers();
    const { rows } = await t.owner.query(
      "select encode(evidence, 'hex') as mark from offer_check where offer_id = $1 and kind = $2",
      [offerId, check],
    );
    return reviewer.post(`/staff/offers/${offerId}/decision`, { check, result, reason, mark: rows[0]?.mark ?? null });
  }

  /** The yes of an owner whose title a reviewer has seen. */
  async function ownerSaysYes(offerId: string) {
    const owner = await t.signIn("Owner of a broker");
    await t.owner.query(
      `insert into authority (offer_id, kind, granted_by, result, checked_at)
       select $1, kind, $2, 'passed', now() from unnest(array['owner_consent', 'title']) as kind`,
      [offerId, owner.id],
    );
    await evaluate(offerId);
    return owner;
  }

  /** Takes an offer from nothing to live, the way a seller and a reviewer would. */
  async function live(
    who: Client,
    options: {
      intent?: "sale" | "rent";
      role?: string;
      property?: object;
      propertyId?: string;
      terms?: object;
      /** False: the seller has not said yes to a public exact place. */
      publicPlace?: boolean;
      /** False: land is left waiting for its live checks. */
      landChecks?: boolean;
    } = {},
  ) {
    const intent = options.intent ?? "sale";
    const property = options.propertyId ? undefined : (options.property ?? (await home()));
    const made = await who.post("/offers", {
      publicPlace: "1",
      intent,
      sellerRole: options.role ?? "owner",
      ...(property ? { property } : { propertyId: options.propertyId }),
      terms: {
        ...(intent === "sale" ? SALE : RENT),
        ...((property as { type?: string } | undefined)?.type === "project" && { ownership: undefined }),
        ...options.terms,
      },
    });
    if (made.status !== 201) throw new Error(`offer refused: ${JSON.stringify(made.body)}`);
    const offerId = made.body.id as string;
    const { rows } = await t.owner.query(
      "select p.type::text, p.details from offer o join property p on p.id = o.property_id where o.id = $1",
      [offerId],
    );
    const { type, details } = rows[0];
    const project = options.role === "builder" && type === "project";
    await verify(who);
    if (options.role === "broker") await verify(who, "rera_agent");
    if (options.role === "builder") await verify(who, "business");
    if (project) await verify(who, "rera_project", details.identity?.reraNumber);
    for (let i = 0; i < 3; i++) await photo(who, offerId);
    const kinds =
      options.role === "representative" ? ["power_of_attorney", "title"] : [project ? "rera_project" : "title"];
    const papers: string[] = [];
    if (options.role === "broker") await ownerSaysYes(offerId);
    else for (const kind of kinds) papers.push((await paper(who, offerId, kind)).id);
    const sent = await who.post(`/offers/${offerId}/submit`);
    if (sent.status !== 200) throw new Error(`submit refused: ${JSON.stringify(sent.body)}`);
    // An older offer, from before the question was asked.
    if (options.publicPlace === false) {
      await t.owner.query("update offer set public_place_agreed_at = null, public_place_text = null where id = $1", [
        offerId,
      ]);
    }
    for (const id of papers) await decidePaper(id);
    if ((type === "plot" || type === "farmland") && options.landChecks !== false) await passLand(offerId);
    return { offerId, propertyId: made.body.propertyId as string, status: await statusOf(offerId) };
  }

  /** The header that an edit of an offer needs. */
  async function version(offerId: string) {
    const { rows } = await t.owner.query("select version from offer where id = $1", [offerId]);
    return { "if-match": `"${rows[0].version}"` };
  }

  /** Offers a time and has the first reviewer accept it. */
  async function book(who: Client, offerId: string, path: "live-video" | "site-visits") {
    const [reviewer] = await reviewers();
    const at = new Date(Date.now() + 3_600_000).toISOString();
    const made = must(await who.post(`/offers/${offerId}/${path}`, { at })).body as { id: string };
    must(await reviewer.post(`/staff/${path}/${made.id}/accept`, { at }));
    return made.id;
  }

  /** Moves an appointment to now, so that its call can be opened. */
  const bringNow = (checkId: string) =>
    t.owner.query("update live_video_check set scheduled_at = now() where id = $1", [checkId]);

  const videoResult = async (offerId: string, more: object = {}) => {
    const { rows } = await t.owner.query(
      `select p.latitude, p.longitude from offer o join property p on p.id = o.property_id where o.id = $1`,
      [offerId],
    );
    return {
      result: "passed",
      reason: "Seller walked the whole boundary",
      checklist: {
        sellerFaceMatchesIdentity: true,
        placeMatchesPin: true,
        boundaryShown: true,
        nobodyElseInPossession: true,
      },
      position: { latitude: rows[0].latitude, longitude: rows[0].longitude, accuracyM: 8 },
      cornersSeen: 4,
      papersShown: ["Sale deed"],
      ...more,
    };
  };

  /** A video check the way the product does it: a time, a call that is answered, the record of it. */
  async function passVideo(who: Client, offerId: string) {
    const [reviewer] = await reviewers();
    const id = await book(who, offerId, "live-video");
    await bringNow(id);
    const call = must(await reviewer.post(`/staff/live-video/${id}/call`)).body as { id: string };
    must(await who.post(`/calls/${call.id}/answer`));
    must(await who.post(`/calls/${call.id}/end`));
    return reviewer.post(`/staff/live-video/${id}/complete`, await videoResult(offerId));
  }

  const must = (reply: { status: number; body: unknown }) => {
    if (reply.status >= 300) throw new Error(`refused: ${JSON.stringify(reply.body)}`);
    return reply;
  };
  const WHY = "Made by a test";

  /** As if the days to cancel a deletion were over. */
  async function finishDeletion(accountId: string) {
    await t.owner.query("update account set delete_after = now() where id = $1", [accountId]);
    await endAccounts(worker);
  }

  /** A signed-in person brought to a state the way staff or the person would. Two states end the session. */
  async function account(state: "active" | "restricted" | "suspended" | "deleted") {
    const who = await t.signIn(`${state} person`);
    if (state === "deleted") {
      must(await who.post("/me/data-requests", { kind: "delete" }));
      await finishDeletion(who.id);
    }
    if (state === "restricted" || state === "suspended") {
      const [first] = await reviewers();
      const action = state === "restricted" ? "restrict" : "suspend";
      const asked = must(await first.post(`/staff/accounts/${who.id}/action`, { action, reason: WHY }));
      if (state === "suspended") {
        const admin = await staffMember("admin");
        if (env.STAFF_PASSKEY === "on") await passkeySession(admin);
        must(await admin.post(`/staff/approvals/${(asked.body as { id: string }).id}`, { decision: "approved" }));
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
    finishDeletion,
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
    book,
    bringNow,
    videoResult,
    passLand,
    paper,
    decidePaper,
    decideCheck,
    ownerSaysYes,
    evaluate,
    statusOf,
    version,
    SALE,
    RENT,
    stop: () => worker.destroy(),
  };
}
