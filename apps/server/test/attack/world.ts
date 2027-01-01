import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect } from "vitest";
import { makeCopies } from "../../src/clock.ts";
import { keyedHash } from "../../src/crypto.ts";
import { settings } from "../../src/settings.ts";
import type { Client, Test } from "../help.ts";
import type { maker } from "../make.ts";

/** Every request the interface has, with whom it is for, as docs/engineering/api.md promises it. */
export function requests() {
  const text = readFileSync(new URL("../../../../docs/engineering/api.md", import.meta.url), "utf8");
  return [...text.matchAll(/^\| (GET|POST|PUT|PATCH|DELETE) `([^`]+)` \| ([^|]+) \|/gm)].map(
    ([, method, path, who]) => ({
      method: method!,
      path: path!,
      name: `${method} ${path}`,
      who: who!.trim(),
    }),
  );
}

export type Headers = Record<string, string>;
export type Asker = ReturnType<Test["client"]>;

export function send(who: Asker, method: string, path: string, body?: unknown, headers?: Headers) {
  if (method === "GET") return who.get(path, headers);
  if (method === "DELETE") return who.delete(path, headers);
  return who[method.toLowerCase() as "post" | "put" | "patch"](path, body, headers);
}

const CSV = [
  "intent,seller_role,type,place,district,address,pin_code,latitude,longitude,area,area_unit,bedrooms,house,street,price,tribal_land,all_owners_agree,owner_died,loan,court_case",
  'sale,owner,home,Shankar Nagar,Raipur,"Lane 9, Shankar Nagar, Raipur",492007,LAT,LON,1400,sqft,3,77001,Lane 9,4500000,no,yes,no,no,no',
].join("\r\n");

/** Two people with a record of every kind, and a stranger who is a checked seller with an office too. */
export async function makeWorld(t: Test, make: ReturnType<typeof maker>) {
  const ok = async (asked: ReturnType<Client["get"]>) => {
    const { status, body } = await asked;
    expect(status, JSON.stringify(body)).toBeLessThan(300);
    return body;
  };
  const one = async (text: string, values: unknown[]) => (await t.owner.query(text, values)).rows[0];
  const id = async (text: string, values: unknown[]) => (await one(text, values)).id as string;
  const soon = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

  const seller = await t.signIn("Victim Seller");
  const buyer = await t.signIn("Victim Buyer");
  const broker = await t.signIn("Broker");
  const stranger = await t.signIn("Stranger");
  const colleague = await t.signIn("Colleague");
  const admin = await make.staffMember("admin");
  await ok(admin.put("/staff/features/advertising", { enabled: true, reason: "Trying adverts" }));
  for (const [who, name] of [
    [seller, "Victim Homes"],
    [stranger, "Stranger Homes"],
  ] as const) {
    await make.verify(who);
    await ok(who.post("/office", { name, kind: "builder" }));
  }
  const live = await make.live(seller);
  const own = await make.live(stranger);
  const asked = await make.live(broker, { role: "broker" });
  const { id: draft } = await ok(
    seller.post("/offers", {
      publicPlace: settings.publicPlaceText,
      intent: "sale",
      sellerRole: "owner",
      property: await make.home(),
      terms: make.SALE,
    }),
  );
  const project = await make.live(seller, {
    role: "builder",
    property: {
      ...(await make.home()),
      type: "project",
      projectName: "Victim Court",
      area: { value: 90_000, unit: "sqft" },
      bedrooms: undefined,
      details: { totalUnits: 240 },
      identity: { reraNumber: "PCGRERA010101000009" },
    },
  });
  await ok(
    seller.post(
      `/offers/${project.offerId}/project/unit-types`,
      { name: "Type A", bedrooms: 2, carpetSqft: 650 },
      await make.version(project.offerId),
    ),
  );
  const unit = await id("select id from project_unit_type where offer_id = $1", [project.offerId]);

  const { id: chat } = await ok(
    buyer.post(`/offers/${live.offerId}/conversations`, { message: { id: randomUUID(), body: "Hello" } }),
  );
  // Both allow calls, so quiet hours never stand in the way.
  for (const who of [seller, buyer]) await ok(who.put(`/conversations/${chat}/call-permission`, { allow: true }));
  const { id: call } = await ok(buyer.post(`/conversations/${chat}/calls`, { medium: "browser_voice" }));
  const { id: visit } = await ok(buyer.post(`/conversations/${chat}/visits`, { startsAt: soon(26) }));
  const past = await id(
    `insert into visit (conversation_id, starts_at, status, proposed_by, seller_id, buyer_said, seller_said)
     values ($1, now() - interval '1 day', 'completed', $2, $3, 'yes', 'yes') returning id`,
    [chat, buyer.id, seller.id],
  );
  const { id: note } = await ok(seller.post(`/leads/${chat}/notes`, { body: "Wants a garden" }));
  const held = await id(
    "insert into held_message (id, conversation_id, sender_id, body, reason) values ($1, $2, $3, 'Pay outside', 'leaving') returning id",
    [randomUUID(), chat, buyer.id],
  );

  const paper = await make.document(seller, "title");
  /** Each sends papers of their own, so that a refusal is about the record and never about the paper. */
  const papers = async (who: Client) => ({
    title: await make.document(who, "title"),
    checklist: await make.document(who, "checklist"),
  });
  const mine = { stranger: await papers(stranger), seller: await papers(seller) };
  const photo = await id("select id from media where offer_id = $1 limit 1", [live.offerId]);
  const { id: open } = await ok(seller.post("/documents", { kind: "title", bytes: 40 }));

  const at = await make.spot();
  const file = CSV.replace("LAT", String(at.latitude)).replace("LON", String(at.longitude));
  const { id: brought } = await ok(seller.post("/imports", { fileName: "list.csv", file }));

  const { number: care } = await ok(
    buyer.post("/me/care", { kind: "write", topic: "other", subject: "A private question", body: "Only for staff" }),
  );
  const { id: search } = await ok(buyer.post("/me/searches", { name: "Mine", filters: { bedrooms: "3" } }));
  const { number: complaint } = await ok(
    buyer.post("/complaints", {
      category: "fake_listing",
      subjectType: "offer",
      subjectId: live.offerId,
      description: "This house does not exist",
    }),
  );
  const email = `victim-${randomUUID()}@example.com`;
  const { id: contact } = await ok(buyer.post("/me/contacts", { contact: email }));
  /** An account without anything in it, whose number the buyer now proves to hold. */
  const idle = await t.signIn("Idle");
  const { id: taken } = await ok(buyer.post("/me/contacts", { contact: idle.phone }));
  await buyer.post(`/me/contacts/changes/${taken}`, { code: t.codeFor(idle.phone) });
  const notice = await id(
    "insert into notification (account_id, dedupe_key, channel, template) values ($1, $2, 'site', 'new_message') returning id",
    [buyer.id, randomUUID()],
  );

  const order = await id(
    "insert into fee_order (account_id, tax_percent, total_paise) values ($1, 18, 11800) returning id",
    [seller.id],
  );
  const payment = await id(
    "insert into payment (account_id, fee_order_id, amount_paise) values ($1, $2, 11800) returning id",
    [seller.id, order],
  );

  await t.owner.query("insert into invoice_series (name) values ('TRY') on conflict do nothing");
  await t.owner.query(
    `insert into tax_invoice (kind, payment_id, series, serial, number, buyer_name, place_of_supply, tax_percent, net_paise,
       central_paise, state_paise, total_paise)
     values ('invoice', $1, 'TRY', 1, 'TRY/1', 'Victim Homes', 'CG', 18, 10000, 900, 900, 11800)`,
    [payment],
  );
  const price = await id(
    `insert into fee_price (tiers, sponsored_paise, added_by) values ('[{"from": 1, "paise": 100}]', 0, $1) returning id`,
    [admin.id],
  );
  const paidOrder = await id(
    "insert into fee_order (account_id, tax_percent, total_paise, begun_at) values ($1, 18, 11800, now()) returning id",
    [seller.id],
  );
  await t.owner.query(
    `insert into payment (account_id, fee_order_id, amount_paise, status, paid_at, provider_reference, invoice_number)
     values ($1, $2, 11800, 'paid', now(), 'paid-before', 'TRY/0')`,
    [seller.id, paidOrder],
  );
  const place = await id(
    "insert into fee_place (account_id, price_id, offer_id, days_waiting) values ($1, $2, $3, 30) returning id",
    [seller.id, price, live.offerId],
  );
  await t.owner.query(
    "insert into fee_line (order_id, place_id, days, sponsored, total_paise) values ($1, $2, 30, false, 11800)",
    [paidOrder, place],
  );
  await ok(
    seller.put("/me/business", { name: "Victim Movers", category: "movers", about: "We move homes inside the city." }),
  );
  const { id: advert } = await ok(
    seller.post("/me/business/adverts", {
      headline: "We move your home",
      body: "Packed in the morning, there in the evening.",
      opens: "page",
      pays: "views",
      areas: [{ name: "Raipur", latitude: at.latitude, longitude: at.longitude, km: 3 }],
      budgetPaise: 100_00,
      startsAt: soon(1),
      endsAt: soon(48),
    }),
  );
  const { id: copy } = await ok(buyer.post("/me/data-requests", { kind: "download" }));
  await makeCopies(make.worker);

  const rights = ["listings.write", "listings.read", "leads.read"];
  const key = await ok(seller.post("/office/keys", { name: "Their program", rights, days: 30 }));
  const strangerKey = await ok(stranger.post("/office/keys", { name: "My program", rights, days: 30 }));
  const office = await id("select organisation_id as id from organisation_member where account_id = $1", [seller.id]);
  const address = await id(
    `insert into partner_address (organisation_id, url, events, secret_encrypted, created_by)
     values ($1, 'https://victim.example.com/events', '{lead}', '\\x01', $2) returning id`,
    [office, seller.id],
  );
  await t.owner.query("insert into organisation_member (organisation_id, account_id, role) values ($1, $2, 'member')", [
    office,
    colleague.id,
  ]);
  await make.verify(colleague);
  const invites = [];
  for (const contact of [buyer.phone, `late-${randomUUID()}@example.com`]) {
    const made = await ok(seller.post("/office/invites", { contact, mayList: true, mayChat: true, mayNumbers: false }));
    invites.push(made.id as string);
  }

  const consent = await id(
    `insert into authority (offer_id, kind, owner_contact_hash, asked_at, ends_at)
     values ($1, 'owner_consent', $2, now(), now() + interval '7 days') returning id`,
    [asked.offerId, keyedHash(seller.phone)],
  );
  const deal = await id(
    "insert into deal (offer_id, seller_id, buyer_id, conversation_id, reason) values ($1, $2, $3, $4, 'sold') returning id",
    [live.offerId, seller.id, buyer.id, chat],
  );
  const sale = await id(
    `insert into sale_report (offer_id, reported_by, owner_id, reason, answer_by)
     values ($1, $2, $3, 'sold', now() + interval '2 days') returning id`,
    [live.offerId, broker.id, seller.id],
  );

  const met = await id(
    `insert into visit (conversation_id, starts_at, status, proposed_by, seller_id, buyer_said, seller_said)
     values ($1, now() - interval '2 days', 'completed', $2, $3, 'yes', 'yes') returning id`,
    [chat, buyer.id, seller.id],
  );
  const review = await id(
    "insert into review (visit_id, author_id, subject_id, rating, body) values ($1, $2, $3, 4, 'All as it was shown') returning id",
    [past, buyer.id, seller.id],
  );
  /** A broker lists the home of the seller too, whose title is checked. */
  const byBroker = async (who: Client) => {
    const { id: offerId } = await ok(
      who.post("/offers", {
        publicPlace: settings.publicPlaceText,
        intent: "sale",
        sellerRole: "broker",
        propertyId: live.propertyId,
        terms: make.SALE,
      }),
    );
    await t.owner.query(
      `update offer set status = 'live', published_at = now(), authority_checked_at = now(),
         availability_confirmed_at = now(), rule_set_id = other.rule_set_id
       from (select rule_set_id from offer where id = $2) as other where offer.id = $1`,
      [offerId, live.offerId],
    );
    await t.owner.query(
      "insert into authority (offer_id, kind, granted_by, result, checked_at) values ($1, 'owner_consent', $2, 'passed', now())",
      [offerId, seller.id],
    );
    return offerId as string;
  };
  const theirs = [await byBroker(broker), await byBroker(await t.signIn("Second broker"))];
  const decided = await id(
    `insert into audit_event (actor_id, action, subject_type, subject_id, reason, details)
     values ($1, 'offer.pause', 'offer', $2, 'Made by a test', $3) returning subject_id as id`,
    [admin.id, project.offerId, { told: [seller.id] }],
  );
  const session = await id("select id from session where account_id = $1", [colleague.id]);
  await t.owner.query(
    "insert into passkey (credential_id, account_id, public_key, name) values ($1, $2, '\\x01', 'Key')",
    [Buffer.from(seller.id), seller.id],
  );

  return {
    colleague,
    theirs,
    decided,
    met,
    email,
    place,
    advert,
    copy,
    review,
    session,
    seller,
    buyer,
    broker,
    stranger,
    live,
    own,
    draft,
    project,
    unit,
    chat,
    call,
    visit,
    past,
    note,
    held,
    paper,
    mine,
    photo,
    open,
    brought,
    taken,
    care,
    search,
    complaint,
    contact,
    notice,
    payment,
    office,
    address,
    invites,
    consent,
    deal,
    sale,
    key: key as { id: string; key: string },
    strangerKey: strangerKey as { id: string; key: string },
  };
}
export type World = Awaited<ReturnType<typeof makeWorld>>;
