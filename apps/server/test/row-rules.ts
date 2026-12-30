import { randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";

export const VICTIM = randomUUID();
export const STRANGER = randomUUID();
export const STAFF = randomUUID();

export async function tablesByKind(owner: pg.ClientBase | pg.Pool) {
  const { rows } = await owner.query<{ name: string; kind: string; rules: boolean }>(
    `select relname as name, coalesce(obj_description(oid, 'pg_class'), 'none') as kind, relrowsecurity as rules
     from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') order by relname`,
  );
  return rows;
}

const OFFER = randomUUID();
const CHAT = randomUUID();
const VISIT = randomUUID();
const CALL = randomUUID();
const PAYMENT = randomUUID();
const COMPLAINT = randomUUID();
const CARE = randomUUID();
const CAPTURE = randomUUID();
const OTHER = randomUUID();
const OFFICE = randomUUID();
const CAMPAIGN = randomUUID();
const FEE_ORDER = randomUUID();
const IMPORT = randomUUID();
const ADDRESS = randomUUID();

/** What makes the row that of the victim, where it is not simply account_id, and what a table insists on. */
const OWN: Record<string, Record<string, unknown>> = {
  account_block: { blocker_id: VICTIM },
  authority: { offer_id: OFFER },
  campaign: { id: CAMPAIGN, business_id: null, offer_id: OFFER, opens: null },
  capture: { id: CAPTURE, offer_id: OFFER, made_by: VICTIM, code: "1234" },
  capture_file: { capture_id: CAPTURE, latitude: 21, longitude: 81 },
  business: { account_id: VICTIM, latitude: null, longitude: null, decided_by: null, website: null, phone: null },
  care_request: { id: CARE },
  feedback: { state: "new" },
  fee_place: { offer_id: null, started_at: null, paid_until: null },
  fee_order: { id: FEE_ORDER },
  fee_line: { order_id: FEE_ORDER },
  held_message: { conversation_id: CHAT, sender_id: VICTIM },
  care_message: { request_id: CARE },
  campaign_day: { campaign_id: CAMPAIGN },
  call_record: { id: CALL, conversation_id: CHAT, live_video_check_id: null },
  complaint: { id: COMPLAINT, raised_by: VICTIM },
  complaint_appeal: { complaint_id: COMPLAINT, raised_by: VICTIM },
  complaint_file: { complaint_id: COMPLAINT },
  complaint_reply: { complaint_id: COMPLAINT },
  conversation: { id: CHAT, buyer_id: OTHER, seller_id: VICTIM },
  deal: { seller_id: VICTIM, buyer_id: OTHER, conversation_id: CHAT },
  lead: { conversation_id: CHAT },
  lead_note: { conversation_id: CHAT, author_id: VICTIM },
  legal_order: { received_at: new Date(), subject_id: OFFER },
  listing_import: { id: IMPORT },
  listing_import_row: { import_id: IMPORT },
  live_video_check: { offer_id: OFFER },
  locality_review: { author_id: VICTIM, state: "waiting", water: 3 },
  media: { offer_id: OFFER, state: "checking" },
  message: { conversation_id: CHAT, sender_id: VICTIM },
  offer: { id: OFFER, seller_id: VICTIM, status: "draft" },
  offer_check: { offer_id: OFFER },
  offer_paper: { offer_id: OFFER },
  organisation: { id: OFFICE, created_by: VICTIM },
  organisation_invite: { organisation_id: OFFICE },
  organisation_member: { organisation_id: OFFICE, account_id: VICTIM },
  organisation_sign_in: { organisation_id: OFFICE, issuer: "https://office.test", domain: "office.test" },
  partner_address: { id: ADDRESS, organisation_id: OFFICE, url: "https://office.test/events", events: ["lead"] },
  partner_event: { address_id: ADDRESS },
  partner_key: { organisation_id: OFFICE, rights: ["listings.write"] },
  payment: { id: PAYMENT, account_id: VICTIM, campaign_id: OTHER },
  phone_call: { call_id: CALL },
  project_progress: { offer_id: OFFER },
  project_registration: { offer_id: OFFER },
  pg_room: { offer_id: OFFER, price_paise: 600_000 },
  project_unit_type: { offer_id: OFFER },
  property_correction: { requested_by: VICTIM },
  recording: { call_id: CALL, buyer_agreed_at: new Date(), seller_agreed_at: new Date() },
  refund: { payment_id: PAYMENT },
  report_figure: { month: "2026-12-01", people: 10 },
  review: { subject_id: VICTIM, hidden_at: new Date() },
  sale_report: { owner_id: VICTIM },
  site_visit: { offer_id: OFFER },
  staff_access: { staff_id: STAFF, complaint_id: COMPLAINT },
  subscription: { starts_at: new Date() },
  tax_invoice: { payment_id: PAYMENT, kind: "invoice" },
  travel_time: { spot: "21.25,81.63" },
  visit: { id: VISIT, conversation_id: CHAT },
  visit_share: { visit_id: VISIT },
};

/** Parents first, because the rules of the others look at them. */
const FIRST = [
  "organisation",
  "organisation_member",
  "campaign",
  "fee_order",
  "listing_import",
  "partner_address",
  "offer",
  "conversation",
  "visit",
  "payment",
  "complaint",
  "live_video_check",
  "call_record",
];

interface Column {
  name: string;
  type: string;
  needed: boolean;
  /** The first value a condition or a type lists. */
  first: string | null;
}

function made({ type, first }: Column): unknown {
  if (first) return first;
  if (type === "uuid") return randomUUID();
  if (type === "bytea") return randomBytes(32);
  if (type === "bool") return true;
  if (type.startsWith("timestamp") || type === "date") return new Date(Date.now() + 60_000);
  if (type === "jsonb" || type.startsWith("_")) return "{}";
  return type === "text" ? "made for the test" : 1;
}

/** One row in each table that is not public: that of the victim, where the table is about people. */
export async function fillTables(owner: pg.ClientBase) {
  // Triggers and references rest. The conditions of each table still hold.
  await owner.query("set local session_replication_role = replica");
  await owner.query("insert into account_role (account_id, role) values ($1, 'reviewer'), ($1, 'admin')", [STAFF]);
  const tables = (await tablesByKind(owner)).filter(({ kind }) => kind !== "public");
  const rank = (name: string) => (FIRST.includes(name) ? FIRST.indexOf(name) : FIRST.length);
  tables.sort((a, b) => rank(a.name) - rank(b.name));
  const rows: { name: string; kind: string; where: string; column: string }[] = [];
  for (const { name, kind } of tables) {
    const { rows: columns } = await owner.query<Column>(
      `select a.attname as name, t.typname as type,
         a.attnotnull and not a.atthasdef and a.attidentity = '' and a.attgenerated = '' as needed,
         coalesce((select enumlabel from pg_enum where enumtypid = t.oid order by enumsortorder limit 1),
           (select (regexp_match(pg_get_constraintdef(c.oid), '\\m' || a.attname || ' = ANY \\(ARRAY\\[''([^'']+)'''))[1]
            from pg_constraint c where c.conrelid = a.attrelid and c.contype = 'c' and a.attnum = any(c.conkey)
            order by 1 nulls last limit 1)) as first
       from pg_attribute a join pg_type t on t.oid = a.atttypid
       where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum`,
      [name],
    );
    const own: Record<string, unknown> = {
      ...(kind === "private" && columns.some((column) => column.name === "account_id") && { account_id: VICTIM }),
      ...OWN[name],
    };
    const values = columns.flatMap((column): [string, unknown][] =>
      column.name in own ? [[column.name, own[column.name]]] : column.needed ? [[column.name, made(column)]] : [],
    );
    const { rows: added } = await owner.query<{ place: string }>(
      `insert into ${name} (${values.map(([column]) => `"${column}"`).join(", ")})
       values (${values.map((_, at) => `$${at + 1}`).join(", ")}) returning ctid::text as place`,
      values.map(([, value]) => value),
    );
    rows.push({ name, kind, where: `ctid = '${added[0]!.place}'`, column: `"${values[0]![0]}"` });
  }
  await owner.query("set local session_replication_role = origin");
  return rows;
}
