// Fills an empty database with a market of the size we promise: a million properties, three million
// offers and five million messages.
//   node load/million.ts local <folder> [scale]        makes its own database in the folder
//   node load/million.ts <owner address> <file> [scale]  fills a staging database that has the tables
// A scale of 0.05 makes a twentieth. The file, or people.json in the folder, holds what run.ts needs.
import { createHash, randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { connect } from "../apps/server/src/db.ts";
import { startLocal } from "../apps/server/src/local-postgres.ts";
import { buildSearchRows } from "../apps/server/src/search-row.ts";
import { draw, sizesOf } from "./pictures.ts";

const pg = createRequire(new URL("../apps/server/package.json", import.meta.url))("pg");

const PROPERTIES = 1_000_000;
const ACCOUNTS = 600_000;
const PLACES = 4_000;
// A quarter meets an offer that is closed and is left out.
const CONVERSATIONS = 1_340_000;
const CHUNK = 20_000;
const WORKERS = 4;
const BUYERS = 2_000;
const SELLERS = 400;

const [first, second, third] = process.argv.slice(2);
if (!first || !second) throw new Error("say where: local <folder> [scale], or <owner address> <file> [scale]");
const scale = Number(third ?? 1);
const many = (number: number) => Math.max(1, Math.round(number * scale));

const freePort = () =>
  new Promise<number>((done) => {
    const probe = createServer().listen(0, () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => done(port));
    });
  });

let ownerUrl = first;
let file = resolve(second);
let stop = async () => {};
if (first === "local") {
  const folder = resolve(second);
  await mkdir(folder, { recursive: true });
  const local = await startLocal(join(folder, "pg"), await freePort(), true);
  ownerUrl = local.ownerUrl;
  file = join(folder, "people.json");
  await draw(join(folder, "files"));
  stop = () => local.server.stop();
}

const pool = new pg.Pool({ connectionString: ownerUrl, max: WORKERS });

async function step<T>(name: string, work: () => Promise<T>): Promise<T> {
  const begun = performance.now();
  const made = await work();
  console.log(`${name}: ${((performance.now() - begun) / 1000).toFixed(1)} s`);
  return made;
}

/** Runs the statement for the numbers 1 to `total`, in parts. It gets the first as $1 and the last as $2. */
async function inParts(total: number, statement: string) {
  const starts = Array.from({ length: Math.ceil(total / CHUNK) }, (_, i) => i * CHUNK + 1);
  await Promise.all(
    Array.from({ length: WORKERS }, async () => {
      for (let from = starts.shift(); from; from = starts.shift()) {
        await pool.query(statement, [from, Math.min(total, from + CHUNK - 1)]);
      }
    }),
  );
}

// Numbers that look random, but are the same in every run and every statement: u(n, salt) lies in [0, 1).
const HELPERS = `
  create schema load;
  create function load.u(n bigint, salt int) returns double precision language sql immutable parallel safe
    return (hashint8extended(n, salt) & 4294967295) / 4294967296.0;
  create unlogged table load.account (n int primary key, id uuid not null);
  create unlogged table load.place (n int primary key, id uuid not null, latitude float8, longitude float8);
  create unlogged table load.property (n int primary key, id uuid not null, type property_type, area float8, low float8);
  create index on load.property (id);
  create unlogged table load.offer (n bigserial primary key, id uuid not null, property_id uuid, seller_id uuid,
    live boolean, published timestamptz);
`;

const TRIGGERS = ["account", "property", "offer", "media", "verification", "authority"];
const triggers = (turn: "enable" | "disable") =>
  pool.query(TRIGGERS.map((table) => `alter table ${table} ${turn} trigger user;`).join(""));

async function fill() {
  const { rows } = await pool.query("select exists (select 1 from account) as used");
  if (rows[0].used) throw new Error("this database holds accounts already, so it is left alone");
  await pool.query(HELPERS);
  // The history and the list of changes are written below in one go.
  await triggers("disable");
  const accounts = many(ACCOUNTS);
  const places = Math.min(PLACES, Math.max(100, many(PLACES * 5)));
  const properties = many(PROPERTIES);

  await step("places", () =>
    pool.query(
      `with made as (
         insert into locality (official_code, state_code, district, name_en, name_hi, latitude, longitude, radius_km,
           search_keys, kind)
         select 'load-' || n, 'CG', 'Load ' || n % 80,
           (array['Ram','Shiv','Laxmi','Gandhi','Nehru','Indira','Shanti','Ganesh','Krishna','Surya'])[1 + n % 10]
             || ' ' || (array['Nagar','Pur','Vihar','Colony','Ganj','Enclave','Bagh'])[1 + n / 10 % 7] || ' ' || n,
           null, 9 + 22 * load.u(n, 1), 72 + 16 * load.u(n, 2), 3, '', 'locality'
         from generate_series(1, $1::int) n returning id, official_code, latitude, longitude
       ) insert into load.place select substr(official_code, 6)::int, id, latitude, longitude from made`,
      [places],
    ),
  );

  await step("accounts", async () => {
    await inParts(
      accounts,
      `with made as (
         insert into load.account select n, uuidv7(-(load.u(n, 3) * interval '700 days')) from generate_series($1::int, $2::int) n
         returning n, id
       ) insert into account (id, email_hash, display_name, language, adult_confirmed_at)
         select id, sha256(id::text::bytea), 'Person ' || n, case when n % 3 = 0 then 'en' else 'hi' end, now() from made`,
    );
    await inParts(
      accounts,
      `insert into verification (account_id, kind, provider, result, checked_at, expires_at)
       select id, 'identity', 'load', 'passed', now(), now() + interval '300 days' from load.account
       where n between $1 and $2 and n % 3 > 0`,
    );
  });

  await step("properties", () =>
    inParts(
      properties,
      `with facts as (
         select g.n, uuidv7(-(load.u(g.n, 4) * interval '600 days')) as id, p.id as place, p.latitude, p.longitude,
           (array['home','flat','flat','flat','building','commercial_unit','plot','plot','farmland','project'])
             [1 + floor(10 * load.u(g.n, 5))]::property_type as type,
           round((300 + 4000 * power(load.u(g.n, 6), 3))::numeric, 2) as area, l.name_en as name
         from generate_series($1::int, $2::int) g(n)
         -- Few places hold most of the properties.
         join load.place p on p.n = (1 + floor(${places} * power(load.u(g.n, 7), 2.5)))::int
         join locality l on l.id = p.id
       ), made as (
         insert into property (id, type, state_code, locality_id, typed_address, pin_code, latitude, longitude,
           location_from, area_sqft, bedrooms, project_name)
         select id, type, 'CG', place, 'House ' || n || ', Main Road, ' || name, 492001,
           latitude + 0.05 * (load.u(n, 8) - 0.5), longitude + 0.05 * (load.u(n, 9) - 0.5), 'map', area,
           case when type in ('home', 'flat') then 1 + floor(4 * load.u(n, 10)) end,
           case when type = 'project' then 'Project ' || n end
         from facts
       ) insert into load.property
         select n, id, type, area, area * (1500 + 9000 * power(load.u(n, 11), 2)) * 100 from facts`,
    ),
  );

  const { rows: rules } = await pool.query("select id from state_rule_set where state_code = 'CG' limit 1");
  await step("offers", () =>
    inParts(
      properties,
      `with facts as (
         select uuidv7(published - now()) as id, f.* from (
           select p.id as property_id, a.id as seller_id, i,
             case when load.u(p.n, 12) < 0.7 then 'sale' else 'rent' end::offer_intent as intent,
             load.u(p.n * 100 + i, 13) < 0.75 as live, p.low * (1 + 0.15 * load.u(p.n * 100 + i, 14)) as price,
             now() - load.u(p.n * 100 + i, 15) * interval '180 days' as published,
             load.u(p.n * 100 + i, 16) as role, load.u(p.n * 100 + i, 17) as confirmed
           from load.property p
           cross join lateral generate_series(1, 1 + least(40, floor(-ln(1 - load.u(p.n, 18)) * 2.466))::int) i
           -- A few brokers have very many offers.
           join load.account a on a.n = (1 + floor(${Math.ceil(accounts / 3)} * power(load.u(p.n * 100 + i, 19), 3)))::int
           where p.n between $1 and $2
         ) f
       ), made as (
         insert into offer (id, property_id, seller_id, seller_role, intent, status, price_paise, deposit_paise,
           maintenance_paise, available_from, notice_period_days, description, rule_set_id, authority_checked_at,
           availability_confirmed_at, published_at, closed_reason, public_place_agreed_at, public_place_text)
         select id, property_id, seller_id,
           (case when role < 0.4 then 'owner' when role < 0.9 then 'broker' else 'builder' end)::seller_role, intent,
           (case when live then 'live' else 'closed' end)::offer_status,
           case when intent = 'rent' then ceil(price / 300 / 10000) * 10000 + 100000 else ceil(price / 100000) * 100000 end,
           case when intent = 'rent' then 2000000 end, case when intent = 'rent' then 0 end,
           case when intent = 'rent' then current_date end, case when intent = 'rent' then 30 end,
           repeat('Quiet street, water day and night, close to school and market. ', 1 + (role * 12)::int),
           '${rules[0].id}', published, greatest(published, now() - confirmed * interval '30 days'), published,
           case when not live then 'sold' end,
           case when role < 0.5 then published end, case when role < 0.5 then 'load' end
         from facts on conflict do nothing returning id, property_id, seller_id, status, published_at, price_paise
       ), history as (
         insert into price_history (offer_id, price_paise, recorded_at) select id, price_paise, published_at from made
       ), events as (
         insert into offer_event (offer_id, to_status, recorded_at) select id, status, published_at from made
       ), proof as (
         insert into authority (offer_id, kind, result, checked_at)
         select id, 'title', 'passed', published_at from made where status = 'live'
       ), photos as (
         insert into media (offer_id, kind, state, public_key, bytes, uploaded_bytes, sha256, position, screening, screened_at, variants)
         select id, 'photo', 'ready', 'load/' || id || '-' || k, 200000, 200000, sha256((id::text || k)::bytea), k, 'clear', now(),
           ${sizesOf("(select type from load.property p where p.id = property_id)", "hashtext(property_id::text)", "k - 1")}
         from made cross join generate_series(1, 2) k where status = 'live'
       ) insert into load.offer (id, property_id, seller_id, live, published)
         select id, property_id, seller_id, status = 'live', published_at from made`,
    ),
  );
  await pool.query("analyze load.offer; analyze load.account; analyze load.property");

  const { rows: counted } = await pool.query("select max(n)::int as offers from load.offer");
  const conversations = many(CONVERSATIONS);
  await step("conversations", () =>
    inParts(
      conversations,
      `with made as (
         insert into conversation (id, offer_id, buyer_id, seller_id, last_sequence, created_at, last_message_at,
           buyer_read_to, seller_read_to)
         select uuidv7(begun - now()), offer_id, buyer_id, seller_id, messages, begun, begun + messages * interval '9 minutes',
           messages, messages from (
           select o.id as offer_id, a.id as buyer_id, o.seller_id,
             1 + least(2000, floor(-ln(1 - load.u(g.n, 21)) * 4.48))::int as messages,
             o.published + load.u(g.n, 22) * (now() - o.published) - interval '1 hour' as begun
           from generate_series($1::int, $2::int) g(n)
           join load.offer o on o.n = (1 + floor(${counted[0].offers} * power(load.u(g.n, 23), 1.5)))::int
           -- The buyers with a session have a hundredth of all chats.
           join load.account a on a.n = (1 + case when g.n % 100 = 0 then ${accounts} - 1 - g.n / 100 % least(${BUYERS}, ${accounts} / 2)
             else floor(${accounts} * load.u(g.n, 24)) end)::int
           where o.live and a.id <> o.seller_id
         ) f on conflict do nothing returning id, buyer_id, seller_id, last_sequence, created_at
       ), said as (
         insert into message (conversation_id, sequence, id, sender_id, kind, body, sent_at)
         select id, s, uuidv7(created_at + s * interval '9 minutes' - now()), case when s % 2 = 1 then buyer_id else seller_id end,
           'text', (array['Is it still available?', 'Yes, you can visit on Sunday.', 'What is the last price?',
             'क्या कागज़ात पूरे हैं?', 'Please send the size of the plot and the road in front of it.', 'ठीक है, कल बात करते हैं।'])
             [1 + s % 6], created_at + s * interval '9 minutes'
         from made cross join lateral generate_series(1, last_sequence) s
       ) select 1`,
    ),
  );

  await step("indexes and figures", async () => {
    for (const table of ["account", "property", "offer", "media", "authority", "conversation", "message"]) {
      await pool.query(`vacuum (analyze) ${table}`);
    }
  });
  await triggers("enable");
  await step("search rows", rowsForSearch);
  // The search reads the rows only once a build of all has ended. The clock then builds them again tomorrow.
  await pool.query(`insert into system_run (name, ran_at, details) values ('search-compare', now(), jsonb_build_object(
    'day', current_date::text, 'after', '', 'done', true, 'complete', true, 'checked', 0, 'different', 0, 'removed', 0, 'ids', '[]'::jsonb))
    on conflict (name) do update set details = excluded.details`);
  await pool.query("vacuum (analyze) search_row");
}

/** By the same code that keeps them up to date in production. */
async function rowsForSearch() {
  const db = connect(ownerUrl, 1);
  try {
    let after = 0;
    for (;;) {
      const { rows } = await pool.query("select n, id from load.property where n > $1 order by n limit 2000", [after]);
      if (!rows.length) return;
      await db.transaction().execute((trx) =>
        buildSearchRows(
          trx,
          rows.map((row: { id: string }) => row.id),
        ),
      );
      after = rows.at(-1).n;
    }
  } finally {
    await db.destroy();
  }
}

/** Signed-in people and names for run.ts. */
async function people() {
  const signIn = async (ids: string[]) => {
    const tokens = ids.map(() => randomBytes(32).toString("base64url"));
    await pool.query(
      `insert into session (account_id, token_hash, expires_at)
       select id, hash, now() + interval '7 days' from unnest($1::uuid[], $2::bytea[]) as made (id, hash)`,
      [ids, tokens.map((token) => createHash("sha256").update(token).digest())],
    );
    return tokens;
  };
  const { rows: talks } = await pool.query(
    `select distinct on (c.buyer_id) c.buyer_id, c.id from conversation c
     join load.account a on a.id = c.buyer_id
     where a.n > (select max(n) from load.account) - $1 order by c.buyer_id, c.last_message_at desc`,
    [BUYERS],
  );
  const buyers = await signIn(talks.map((row: { buyer_id: string }) => row.buyer_id));
  const { rows: drafts } = await pool.query(
    `insert into offer (property_id, seller_id, seller_role, intent)
     select p.id, a.id, 'owner', 'sale' from load.property p
     join load.account a on a.n = (select max(n) from load.account) / 2 + p.n where p.n <= $1
     returning id, seller_id`,
    [Math.min(SELLERS, Math.floor(many(ACCOUNTS) / 4))],
  );
  const sellers = await signIn(drafts.map((row: { seller_id: string }) => row.seller_id));
  const { rows: seen } = await pool.query(
    "select distinct property_id as id from (select property_id from load.offer where live order by load.u(n, 31) limit 5000) o",
  );
  const { rows: places } = await pool.query(
    "select p.id, l.name_en as name, l.latitude, l.longitude from load.place p join locality l on l.id = p.id order by p.n limit 400",
  );
  const data = {
    buyers: talks.map((row: { id: string }, at: number) => ({ token: buyers[at], conversation: row.id })),
    sellers: drafts.map((row: { id: string }, at: number) => ({ token: sellers[at], offer: row.id })),
    properties: seen.map((row: { id: string }) => row.id),
    places,
  };
  await writeFile(file, JSON.stringify(data));
}

try {
  await fill();
  await step("people", people);
  await pool.query("drop schema load cascade");
  const { rows } = await pool.query(
    `select (select count(*) from property) as properties, (select count(*) from offer) as offers,
       (select count(*) from message) as messages, (select count(*) from search_row) as "searchRows",
       pg_size_pretty(pg_database_size(current_database())) as size`,
  );
  console.log(rows[0]);
} finally {
  await pool.end();
  await stop();
}
process.exit(process.exitCode ?? 0);
