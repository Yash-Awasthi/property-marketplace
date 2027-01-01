import pg from "pg";
import { encrypt, keyedHash } from "./crypto.ts";
import { addPictures, DEMO_PEOPLE } from "./demo.ts";
import { polygonText } from "./geo.ts";
import { NOTICE_VERSION } from "./settings.ts";

/**
 * A market that looks lived in, for showing the site to people: several hundred invented listings in Raipur and other
 * towns, with sellers, prices, reviews and figures. Every property page still says that it is a demonstration.
 * The same every time, because the chance numbers start from one seed.
 */
let seed = 20261230;
const chance = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};
const from = (low: number, high: number) => low + Math.floor(chance() * (high - low + 1));
const one = <T>(list: readonly T[]): T => list[Math.floor(chance() * list.length)]!;
const often = (share: number) => chance() < share;
const step = (value: number, by: number) => Math.max(by, Math.round(value / by) * by);

/** Rupees for a square foot of a flat, and how many listings. Invented, in a sensible order. */
const PLACES: [name: string, city: string, pin: string, rate: number, listings: number][] = [
  ["Shankar Nagar", "Raipur", "492007", 5200, 20],
  ["Telibandha", "Raipur", "492006", 5600, 16],
  ["Devendra Nagar", "Raipur", "492009", 5400, 12],
  ["Civil Lines", "Raipur", "492001", 6800, 10],
  ["Samta Colony", "Raipur", "492001", 6000, 10],
  ["Pandri", "Raipur", "492004", 4600, 10],
  ["Mowa", "Raipur", "492007", 3900, 14],
  ["Saddu", "Raipur", "492014", 3400, 14],
  ["Kachna", "Raipur", "492014", 3600, 12],
  ["Labhandih", "Raipur", "492012", 4300, 12],
  ["Amlidih", "Raipur", "492006", 3900, 14],
  ["Santoshi Nagar", "Raipur", "492001", 3200, 8],
  ["Bhatagaon", "Raipur", "492013", 3100, 8],
  ["Kota", "Raipur", "492010", 3700, 8],
  ["Tatibandh", "Raipur", "492099", 3300, 10],
  ["Vidhan Sabha Road", "Raipur", "493111", 3300, 10],
  ["Dunda", "Raipur", "492015", 2600, 8],
  ["Mandir Hasaud", "Raipur", "492101", 1900, 8],
  ["Nava Raipur", "Raipur", "492101", 3800, 14],
  ["Bhilai", "Durg", "490006", 3400, 14],
  ["Durg", "Durg", "491001", 3000, 8],
  ["Bilaspur", "Bilaspur", "495001", 3600, 14],
  ["Korba", "Korba", "495677", 2800, 6],
  ["Raigarh", "Raigarh", "496001", 2900, 6],
  ["Rajnandgaon", "Rajnandgaon", "491441", 2400, 6],
];
const FIRST =
  "Asha Rajesh Sunita Manoj Kavita Deepak Rekha Sanjay Neha Vivek Pooja Amit Shweta Rahul Anjali Prakash Lata Nitin Meena Gaurav Seema Harish Ritu Ajay Farida Imran Mary Joseph Gurpreet Usha".split(
    " ",
  );
const LAST =
  "Verma Sahu Agrawal Tiwari Patel Sharma Dewangan Chandrakar Jain Mishra Yadav Thakur Gupta Nair Khan Singh Bansal Sinha Pandey Rao".split(
    " ",
  );
const BLOCKS =
  "Kesar Heights|Neem Court|Palash Enclave|Gulmohar Homes|Sal Vatika|Chandan Court|Champa Residency|Kachnar Greens|Amaltas Towers|Mahua Park|Parijat Homes|Bel Vihar".split(
    "|",
  );
const ROADS = "Temple Road|School Road|Lake Road|Market Road|Garden Lane|Station Road|Ring Road|Canal Road".split("|");
const FACING = ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const;
const PROJECTS: [name: string, place: string, percent: number][] = [
  ["Amaltas Greens", "Nava Raipur", 45],
  ["Palash City", "Saddu", 80],
  ["Mahua Residency", "Kachna", 100],
  ["Sal Heights", "Vidhan Sabha Road", 20],
  ["Champa Square", "Labhandih", 65],
  ["Kesar Valley", "Bhilai", 55],
  ["Arpa Vista", "Bilaspur", 30],
];
const OFFICES = ["Griha Realty", "Sahyog Properties", "Nivas Advisors", "Sthan Estates", "Aangan Homes"];
const BUILDERS = ["Amaltas Infra", "Mahua Developers", "Palash Buildcon"];

type Seller = { id: string; role: "owner" | "broker" | "builder" | "representative" };
type Place = { id: string; latitude: number; longitude: number };

/** What each kind of seller writes. Different words, as from different people. */
type Facts = Record<string, unknown> & { parking?: number; roadWidthFt?: number };

function words(type: string, place: string, facts: Facts, rent: boolean): string {
  const opening: Record<string, string[]> = {
    home: [
      "Independent house on a quiet lane.",
      "Family house with a small front yard.",
      "Well kept house with good light in every room.",
      "Corner house, open on two sides.",
    ],
    flat: [
      "Airy flat with a balcony that gets the morning sun.",
      "Flat in a well run society with a lift.",
      "Bright flat, painted last year.",
      "Compact and practical flat with cross ventilation.",
    ],
    plot: [
      "Level plot, ready to build on.",
      "Plot with a clear boundary wall on two sides.",
      "Residential plot on a wide road.",
    ],
    farmland: ["Fertile field with water through the year.", "Field beside a village road, used for paddy."],
    building: ["Whole building with shops below and homes above.", "Three floors, all in use today."],
    commercial_unit: [
      "Shop facing a busy road.",
      "Office with a reception and two cabins.",
      "Ground floor space with a shutter.",
    ],
    pg: ["Clean rooms and home food.", "Quiet house for students and working people."],
  };
  const near = [
    `The market of ${place} is a short walk away.`,
    "A school and a clinic are within a kilometre.",
    "A bus stop is five minutes on foot.",
    "The main road is close, but the lane is quiet.",
    "The daily vegetable market is around the corner.",
  ];
  const more = [
    facts.water === "both" && "Municipal water and a borewell.",
    facts.parking && `Covered parking for ${facts.parking === 1 ? "one car" : `${facts.parking} cars`}.`,
    facts.furnishing === "full" && "Beds, wardrobes and kitchen fittings stay.",
    facts.roadWidthFt && `The road in front is ${facts.roadWidthFt} feet wide.`,
    rent
      ? one(["Notice of one month.", "Society charges are included.", "Available after a fresh coat of paint."])
      : one([
          "Papers can be seen at the visit.",
          "The price is open to a fair offer.",
          "Reason for selling: moving to another city.",
        ]),
    one(["Visits in the evening or on Sunday.", "Please message before a visit.", "Visits on any day after ten."]),
  ].filter(Boolean);
  return [one(opening[type]!), one(near), ...more].join(" ");
}

/** What was confirmed for a demonstration long ago is confirmed again, or the clock would hide it. */
export async function freshen(ownerUrl: string): Promise<void> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    await client.query(
      `update offer o set availability_confirmed_at = now() from property p
       where p.id = o.property_id and p.details ? 'demonstration' and o.status = 'live'`,
    );
  } finally {
    await client.end();
  }
}

/** A smaller share is for the tests. */
export async function addMarket(ownerUrl: string, filesDir: string, share = 1): Promise<void> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    const { rowCount } = await client.query("select 1 from property_identity where key = 'market|0'");
    if (rowCount) return;
    console.log("Adding the market to show. This takes some minutes, once.");
    await client.query("begin");
    await new Market(client, filesDir).fill(share);
    await client.query("commit");
    console.log("The market is ready.");
  } catch (error) {
    await client.query("rollback");
    console.error("The market was not added:", (error as Error).message);
  } finally {
    await client.end();
  }
}

class Market {
  people = 0;
  made = 0;
  places = new Map<string, Place>();
  rules = "";
  used = new Set<string>();
  /** The office of a broker or builder, which owns what they list. */
  offices = new Map<string, string>();
  offers: { id: string; propertyId: string; seller: Seller; paise: number; days: number }[] = [];
  readonly client: pg.Client;
  readonly filesDir: string;
  constructor(client: pg.Client, filesDir: string) {
    this.client = client;
    this.filesDir = filesDir;
  }

  async one<T = { id: string }>(text: string, values: unknown[] = []): Promise<T> {
    return (await this.client.query(text, values)).rows[0] as T;
  }

  async person(role: Seller["role"] | "buyer"): Promise<Seller> {
    let name = "";
    do name = `${one(FIRST)} ${one(LAST)}`;
    while (this.used.has(name));
    this.used.add(name);
    const phone = `+9190000${String(10_000 + this.people++)}`;
    const { id } = await this.one(
      `insert into account (phone_hash, phone_encrypted, display_name, language, adult_confirmed_at, created_at)
       values ($1, $2, $3, 'en', now(), now() - make_interval(days => $4)) returning id`,
      [keyedHash(phone), encrypt(phone), name, from(70, 300)],
    );
    await this.client.query("insert into account_role (account_id, role) values ($1, 'member')", [id]);
    await this.client.query(
      `insert into consent (account_id, purpose, notice_version, language, given) values ($1, 'service', '${NOTICE_VERSION}', 'en', true)`,
      [id],
    );
    const kinds = { owner: ["identity"], representative: ["identity"], broker: ["identity", "rera_agent"] };
    const own = role === "buyer" ? ["identity"] : role === "builder" ? ["identity", "business"] : kinds[role];
    for (const kind of own) await this.verified(id, kind, kind === "rera_agent" ? `DEMO-AGENT-${this.people}` : null);
    return { id, role: role === "buyer" ? "owner" : role };
  }

  verified(account: string, kind: string, reference: string | null) {
    return this.client.query(
      `insert into verification (account_id, kind, reference, provider, result, checked_at, expires_at)
       values ($1, $2, $3, 'demonstration', 'passed', now(), now() + interval '1 year')`,
      [account, kind, reference],
    );
  }

  async office(name: string, kind: "broker" | "builder", members: Seller[]) {
    const { id } = await this.one(
      "insert into organisation (name, kind, created_by) values ($1, $2, $3) returning id",
      [name, kind, members[0]!.id],
    );
    for (const member of members) this.offices.set(member.id, id);
    for (const [index, member] of members.entries())
      await this.client.query(
        "insert into organisation_member (organisation_id, account_id, role) values ($1, $2, $3)",
        [id, member.id, index ? "member" : "owner"],
      );
  }

  async property(p: {
    type: string;
    place: string;
    address: string;
    pin: string;
    area: number;
    bedrooms?: number | null;
    details: Record<string, unknown>;
    name?: string;
  }) {
    const { id: localityId, latitude, longitude } = this.places.get(p.place)!;
    // Up to about 900 m from the middle, so that the pins do not stand on each other.
    const [lat, lng] = [latitude + (chance() - 0.5) * 0.016, longitude + (chance() - 0.5) * 0.016];
    const land = p.type === "plot" || p.type === "farmland";
    const half = Math.sqrt(p.area / 10.7639) / 2 / 111_200;
    const ring: [number, number][] = [
      [lng - half * 1.07, lat - half],
      [lng + half * 1.07, lat - half],
      [lng + half * 1.07, lat + half],
      [lng - half * 1.07, lat + half],
    ];
    const { id } = await this.one(
      `insert into property (type, state_code, locality_id, typed_address, pin_code, latitude, longitude, location_from, area_sqft, bedrooms, details, boundary, boundary_geojson, project_name)
       values ($1, 'CG', $2, $3, $4, $5, $6, 'map', $7, $8, $9, $10, $11, $12) returning id`,
      [
        p.type,
        localityId,
        p.address,
        p.pin,
        lat,
        lng,
        p.area,
        p.bedrooms ?? null,
        { ...p.details, demonstration: true },
        land ? polygonText(ring) : null,
        land ? { type: "Polygon", coordinates: [[...ring, ring[0]]] } : null,
        p.name ?? null,
      ],
    );
    await this.client.query("insert into property_identity values ($1, 'municipal', $2)", [
      `market|${this.made++}`,
      id,
    ]);
    await this.client.query(
      `insert into property_viewer (property_id, viewer)
       select $1, decode(md5(random()::text), 'hex') from generate_series(1, (random() * 90)::int)`,
      [id],
    );
    return { id, lat, lng, land };
  }

  async offer(
    place: { id: string; lat: number; lng: number; land: boolean },
    type: string,
    seller: Seller,
    o: { rent: boolean; rupees: number; text: string; deposit?: number; owner?: string; sold?: boolean },
  ) {
    const days = from(1, 75);
    const paise = Math.round(o.rupees) * 100;
    const brokerage = seller.role === "broker" && often(0.7) ? (o.rent ? paise / 2 : Math.round(paise / 100)) : 0;
    const { id } = await this.one(
      `insert into offer (property_id, seller_id, seller_role, intent, status, price_paise, deposit_paise, maintenance_paise, brokerage_paise,
         available_from, notice_period_days, description, tribal_land, rule_set_id, authority_checked_at, published_at, availability_confirmed_at,
         public_place_agreed_at, public_place_text, ownership, ownership_at, created_at, closed_reason, organisation_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'no', $13, now(), now() - make_interval(days => $14), now(),
         now(), 'demo', $15, case when $15::jsonb is not null then now() end, now() - make_interval(days => $14), $16, $17) returning id`,
      [
        place.id,
        seller.id,
        seller.role,
        o.rent ? "rent" : "sale",
        o.sold ? "closed" : "live",
        paise,
        o.rent ? (o.deposit ?? o.rupees * 2) * 100 : null,
        o.rent ? from(0, 4) * 500_00 : null,
        brokerage,
        o.rent ? new Date(Date.now() + from(0, 40) * 86_400_000) : null,
        o.rent ? 30 : null,
        o.text,
        this.rules,
        days,
        o.rent || type === "project"
          ? null
          : { allAgree: "yes", ownerDied: "no", loan: often(0.2) ? "yes" : "no", courtCase: "no" },
        o.sold ? "sold" : null,
        this.offices.get(seller.id) ?? null,
      ],
    );
    const papers = {
      owner: ["title"],
      representative: ["power_of_attorney", "title"],
      broker: ["owner_consent", "title"],
    };
    const kinds = seller.role === "builder" ? [type === "project" ? "rera_project" : "title"] : papers[seller.role];
    for (const kind of kinds)
      await this.client.query(
        "insert into authority (offer_id, kind, granted_by, result, checked_at) values ($1, $2, $3, 'passed', now())",
        [id, kind, seller.role === "broker" ? o.owner : null],
      );
    if (o.sold) return id;
    if (place.land)
      await this.client.query(
        "insert into live_video_check (offer_id, reviewer_id, completed_at, result, expires_at) values ($1, (select account_id from account_role where role = 'reviewer' limit 1), now(), 'passed', now() + interval '1 year')",
        [id],
      );
    // One set for a property, so that its sellers do not show different houses. The small demonstration has those below 100.
    if (!this.offers.some((offer) => offer.propertyId === place.id))
      await addPictures(this.client, this.filesDir, id, 100 + this.offers.length, type);
    await this.client.query(
      `insert into offer_day (offer_id, day, views, contacts)
       select $1, current_date - n, (random() * $2)::int, (random() * 1.2)::int from generate_series(1, least(28, $3::int)) n
       on conflict do nothing`,
      [id, from(8, 45), days],
    );
    this.offers.push({ id, propertyId: place.id, seller, paise, days });
    return id;
  }

  async fill(share: number) {
    const { rows } = await this.client.query("select id, name_en, latitude, longitude from locality where not learned");
    for (const row of rows) if (!this.places.has(row.name_en)) this.places.set(row.name_en, row);
    this.rules = (
      await this.one("select id from state_rule_set where state_code = 'CG' order by version desc limit 1")
    ).id;
    const several = async (role: Parameters<Market["person"]>[0], count: number) => {
      const list: Seller[] = [];
      for (let index = 0; index < count; index++) list.push(await this.person(role));
      return list;
    };
    const [owners, brokers, builders, buyers] = [
      await several("owner", 150),
      await several("broker", 14),
      await several("builder", 3),
      await several("buyer", 24),
    ];
    for (const [index, name] of OFFICES.entries())
      await this.office(name, "broker", brokers.slice(index * 2, index * 2 + 2));
    for (const [index, name] of BUILDERS.entries()) await this.office(name, "builder", [builders[index]!]);

    let next = 0;
    for (const area of PLACES)
      for (let index = 0; index < Math.round(area[4] * share); index++)
        await this.listing(area, owners[next++ % owners.length]!, brokers);
    // The page of prices names a middle price from 30 properties of a kind on.
    for (const area of PLACES.slice(0, 2))
      for (let index = 0; index < Math.round(28 * share); index++)
        await this.listing(area, owners[next++ % owners.length]!, brokers, true);
    for (const [index, [name, place, percent]] of PROJECTS.entries())
      await this.project(name, place, percent, builders[index % builders.length]!, index);
    for (let index = 0; index < 10; index++) await this.hostel(owners[index * 7]!, index);
    await this.trust(brokers, builders, owners, buyers);
    await this.neighbourhoods(buyers);
    await this.rename();
    await this.history();
  }

  async listing(
    [place, city, pin, rate]: (typeof PLACES)[number],
    owner: Seller,
    brokers: Seller[],
    flatForSale = false,
  ) {
    const village = ["Mandir Hasaud", "Dunda", "Rajnandgaon", "Raigarh"].includes(place);
    const roll = flatForSale ? 0 : chance();
    const type =
      roll < 0.36
        ? "flat"
        : roll < 0.64
          ? "home"
          : roll < 0.82
            ? "plot"
            : roll < 0.92
              ? "commercial_unit"
              : village
                ? "farmland"
                : "building";
    const bedrooms = type === "flat" ? one([1, 2, 2, 2, 3, 3, 4]) : type === "home" ? one([2, 2, 3, 3, 4, 5]) : null;
    const area = {
      flat: () => step(320 + bedrooms! * 370 + from(-60, 120), 10),
      home: () => step(420 + bedrooms! * 440 + from(-100, 250), 50),
      plot: () => one([1000, 1200, 1500, 1800, 2000, 2400, 3000]),
      commercial_unit: () => step(from(180, 1400), 20),
      building: () => step(from(3200, 9000), 100),
      farmland: () => from(1, 5) * 43_560,
    }[type]();
    const block = one(BLOCKS);
    const road = one(ROADS);
    const number = from(1, 180);
    const address = {
      flat: `${block}, ${road}, ${place}`,
      home: `House ${number}, ${road}, ${place}`,
      plot: `Plot ${number}, near ${road}, ${place}`,
      commercial_unit: `Shop ${from(1, 40)}, ${road}, ${place}`,
      building: `${number}, ${road}, ${place}`,
      farmland: `Field beside ${road}, ${place}`,
    }[type];
    const floors = from(3, 11);
    const built = from(2004, 2025);
    const facts: Record<string, unknown> = {
      flat: {
        bathrooms: Math.max(1, bedrooms! - from(0, 1)),
        floor: from(0, floors),
        totalFloors: floors,
        builtYear: built,
        furnishing: one(["none", "part", "part", "full"]),
        parking: from(0, 2),
        facing: one(FACING),
        water: one(["municipal", "both"]),
        electricity: true,
        identity: { building: block, tower: one(["A", "B", "C"]) },
      },
      home: {
        bathrooms: Math.max(1, bedrooms! - from(0, 1)),
        totalFloors: from(1, 3),
        builtYear: built,
        furnishing: one(["none", "part", "full"]),
        parking: from(1, 2),
        facing: one(FACING),
        water: one(["municipal", "borewell", "both"]),
        electricity: true,
      },
      plot: {
        landUse: "residential",
        diverted: true,
        roadWidthFt: one([20, 24, 30, 40, 60]),
        facing: one(FACING),
        water: one(["municipal", "borewell", "none"]),
        electricity: often(0.8),
        identity: { khasra: `${from(20, 900)}/${from(1, 9)}`, plot: String(number) },
      },
      commercial_unit: {
        floor: from(0, 3),
        totalFloors: from(3, 6),
        areaKind: "carpet",
        furnishing: one(["none", "part", "full"]),
        builtYear: built,
        parking: from(0, 3),
        powerKw: from(3, 20),
      },
      building: {
        totalFloors: from(2, 5),
        builtYear: built,
        parking: from(3, 12),
        lifts: from(0, 2),
        areaKind: "built_up",
      },
      farmland: {
        landUse: "agricultural",
        diverted: false,
        water: "borewell",
        electricity: true,
        roadWidthFt: one([12, 20]),
        identity: { khasra: `${from(20, 900)}/${from(1, 9)}` },
      },
    }[type]!;
    const share = { flat: 1, home: 1.25, plot: 0.55, commercial_unit: 1.7, building: 1.35, farmland: 0.045 }[type];
    const value = area * rate * share * (0.88 + chance() * 0.26);
    const rent =
      !flatForSale &&
      ["flat", "home", "commercial_unit"].includes(type) &&
      often(type === "commercial_unit" ? 0.7 : 0.42);
    const rupees = rent
      ? step((value * (type === "commercial_unit" ? 0.0052 : 0.0029)) | 0, 500)
      : step(value, value > 10_000_000 ? 500_000 : value > 3_000_000 ? 50_000 : 25_000);
    const at = await this.property({
      type,
      place,
      pin,
      area,
      bedrooms,
      details: facts,
      address: `${address}, ${city === place ? "Chhattisgarh" : city}`,
    });
    const brokerOnly = often(0.25);
    const say = () => words(type, place, facts, rent);
    if (!brokerOnly) await this.offer(at, type, owner, { rent, rupees, text: say() });
    // One property, several sellers: the main idea of the site.
    const helpers = brokerOnly ? 1 : often(0.32) ? from(1, 3) : 0;
    const start = from(0, brokers.length - 1);
    for (let index = 0; index < helpers; index++) {
      const asked = step(rupees * (1 + (chance() - 0.35) * 0.06), rent ? 500 : 25_000);
      const seller = brokers[(start + index) % brokers.length]!;
      await this.offer(at, type, seller, { rent, rupees: asked, text: say(), owner: owner.id });
    }
  }

  async project(name: string, place: string, percent: number, builder: Seller, index: number) {
    const [, , pin, rate] = PLACES.find((row) => row[0] === place)!;
    const number = `DEMO-PROJECT-${index + 1}`;
    await this.verified(builder.id, "rera_project", number);
    const units = from(40, 160);
    const ready = new Date(Date.now() + (100 - percent) * 12 * 86_400_000).toISOString().slice(0, 10);
    const at = await this.property({
      type: "project",
      place,
      pin,
      area: from(60, 180) * 1000,
      name,
      address: `${name}, ${one(ROADS)}`,
      details: { totalUnits: units, readyBy: ready, identity: { reraNumber: number } },
    });
    const sizes = [2, 3, 4].slice(0, from(2, 3));
    const price = (rooms: number) => step((260 + rooms * 330) * rate * 1.3, 50_000);
    const id = await this.offer(at, "project", builder, {
      rent: false,
      rupees: price(2),
      text: `${name} has homes of ${sizes.join(", ")} bedrooms around an open garden, with a play area, a walking path and covered parking. A sample flat can be visited on any day.`,
    });
    await this.client.query(
      "insert into project_registration (offer_id, number, covers, ends_on) values ($1, $2, 'All towers', current_date + 900)",
      [id, number],
    );
    for (const [position, rooms] of sizes.entries()) {
      const total = Math.floor(units / sizes.length);
      await this.client.query(
        `insert into project_unit_type (offer_id, name, bedrooms, carpet_sqft, built_up_sqft, price_paise, price_on, units_total, units_left, left_on, position)
         values ($1, $2, $3, $4, $5, $6, now(), $7, $8, now(), $9)`,
        [
          id,
          `${rooms} bedrooms`,
          rooms,
          260 + rooms * 330,
          330 + rooms * 420,
          price(rooms) * 100,
          total,
          from(2, total),
          position,
        ],
      );
    }
    const stages = [
      ["foundation", 10, "Foundation finished."],
      ["structure", 45, "Structure of the first tower finished."],
      ["finishing", 80, "Plaster and tiles in progress."],
      ["ready", 100, "Homes are handed over."],
    ] as const;
    for (const [at, [stage, done, note]] of stages.filter((entry) => entry[1] <= Math.max(10, percent)).entries())
      await this.client.query(
        "insert into project_progress (offer_id, stage, percent, note, happened_on) values ($1, $2, $3, $4, current_date - $5::int)",
        [id, stage, done, note, 400 - at * 110],
      );
  }

  async hostel(owner: Seller, index: number) {
    const [place, city, pin, rate] = PLACES[[0, 1, 2, 6, 10, 14, 18, 19, 21, 21][index]!]!;
    const details = {
      meals: one(["breakfast", "two", "three"]),
      laundry: often(0.6),
      cleaning: true,
      internet: true,
      parking: from(2, 8),
      closesAt: one(["21:30", "22:00", "22:30"]),
      forWhom: (["women", "men", "everyone"] as const)[index % 3],
      furnishing: "full",
      totalFloors: from(2, 4),
      builtYear: from(2008, 2024),
    };
    const at = await this.property({
      type: "pg",
      place,
      pin,
      area: from(18, 45) * 100,
      details,
      address: `${one(BLOCKS)} Hostel, ${one(ROADS)}, ${place}, ${city === place ? "Chhattisgarh" : city}`,
    });
    const triple = step(rate + from(-300, 500), 100);
    const id = await this.offer(at, "pg", owner, {
      rent: true,
      rupees: triple,
      deposit: triple,
      text: words("pg", place, details, true),
    });
    for (const [sharing, factor] of [
      [1, 1.9],
      [2, 1.3],
      [3, 1],
    ] as const)
      await this.client.query(
        "insert into pg_room (offer_id, sharing, price_paise, deposit_paise, free_beds) values ($1, $2, $3, $3, $4)",
        [id, sharing, step(triple * factor, 100) * 100, sharing === 3 ? from(1, 6) : from(0, 3)],
      );
  }

  /** Visits with reviews, and the deals that make a verified seller. */
  async trust(brokers: Seller[], builders: Seller[], owners: Seller[], buyers: Seller[]) {
    const said: [number, string][] = [
      [5, "Came on time and showed every room. The price was as written."],
      [5, "Answered all questions about the papers before the visit."],
      [4, "Polite and clear. The visit started a little late."],
      [4, "The property was as in the pictures. Good to deal with."],
      [5, "No pressure at all. We could look around in peace."],
      [3, "The place was fine, but the parking was smaller than I thought."],
      [4, "Told us openly what needs repair."],
    ];
    const chat = async (offerId: string, seller: Seller, buyer: Seller, days: number) => {
      const { id } = await this.one(
        `insert into conversation (offer_id, buyer_id, seller_id, last_sequence, buyer_read_to, seller_read_to, last_message_at, created_at)
         values ($1, $2, $3, 2, 2, 2, now() - make_interval(days => $4), now() - make_interval(days => $4)) returning id`,
        [offerId, buyer.id, seller.id, days],
      );
      for (const [index, body] of ["Hello, may I see it this week?", "Yes, please choose a time."].entries())
        await this.client.query(
          `insert into message (conversation_id, sequence, id, sender_id, kind, body, sent_at)
           values ($1, $2, gen_random_uuid(), $3, 'text', $4, now() - make_interval(days => $5))`,
          [id, index + 1, index ? seller.id : buyer.id, body, days],
        );
      return id;
    };
    for (const seller of [...brokers, ...builders, ...owners.slice(0, 20)]) {
      const own = this.offers.filter((offer) => offer.seller.id === seller.id);
      if (!own.length) continue;
      const start = from(0, buyers.length - 1);
      for (let index = 0; index < (seller.role === "owner" ? from(0, 2) : from(3, 6)); index++) {
        const buyer = buyers[(start + index) % buyers.length]!;
        const days = from(2, 60);
        const chatId = await chat(own[index % own.length]!.id, seller, buyer, days + 2);
        const { id: visitId } = await this.one(
          `insert into visit (conversation_id, starts_at, status, proposed_by, seller_id, seller_said, buyer_said, said_at, created_at)
           values ($1, now() - make_interval(days => $2), 'completed', $3, $4, 'yes', 'yes', now() - make_interval(days => $2), now() - make_interval(days => $2 + 1)) returning id`,
          [chatId, days, buyer.id, seller.id],
        );
        const [rating, body] = one(said);
        await this.client.query(
          "insert into review (visit_id, author_id, subject_id, rating, body, created_at) values ($1, $2, $3, $4, $5, now() - make_interval(days => $6))",
          [visitId, buyer.id, seller.id, rating, body, days - 1],
        );
      }
    }
    for (const seller of [brokers[0]!, brokers[3]!, brokers[6]!, builders[0]!])
      for (let index = 0; index < 3; index++) {
        const [place, city, pin, rate] = one(PLACES);
        const at = await this.property({
          type: "flat",
          place,
          pin,
          area: 1050,
          bedrooms: 2,
          details: { bathrooms: 2 },
          address: `${one(BLOCKS)}, ${one(ROADS)}, ${place}, ${city}`,
        });
        const sold = {
          rent: false,
          rupees: step(1050 * rate, 50_000),
          text: "Sold.",
          owner: owners[40 + index]!.id,
          sold: true,
        };
        const offerId = await this.offer(at, "flat", seller, sold);
        const buyer = buyers[index * 3]!;
        const chatId = await chat(offerId, seller, buyer, 30 + index);
        await this.client.query(
          `insert into deal (offer_id, seller_id, conversation_id, buyer_id, reason, seller_said, buyer_said, by_paper, confirmed_at, counts)
           values ($1, $2, $3, $4, 'sold', 'yes', 'yes', $5, now() - interval '9 days', true)`,
          [offerId, seller.id, chatId, buyer.id, index === 0],
        );
      }
  }

  /** What residents say, and prices of the last year, so that the pages of places are not empty. */
  async neighbourhoods(buyers: Seller[]) {
    const said = [
      "Quiet in the evening and good for families. The market is close.",
      "Water comes every morning. Traffic is heavy at school time.",
      "Roads were repaired last year and street lights work.",
      "Plenty of shops and clinics. Parking can be hard on Sundays.",
      "Green and open. Buses are few after nine in the evening.",
    ];
    for (const [index, [name, , , rate]] of PLACES.entries()) {
      const place = this.places.get(name)!.id;
      for (let each = 0; each < from(1, 3); each++)
        await this.client.query(
          `insert into locality_review (locality_id, author_id, water, power, noise, roads, safety, transport, body, lives, from_year, known_by, created_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'now', $10, 'own_word', now() - make_interval(days => $11))`,
          [
            place,
            buyers[(index + each * 9) % buyers.length]!.id,
            from(3, 5),
            from(3, 5),
            from(2, 5),
            from(2, 5),
            from(3, 5),
            from(2, 5),
            said[(index + each) % said.length],
            from(2005, 2023),
            from(5, 200),
          ],
        );
      for (const [type, share] of [
        ["flat", 1],
        ["home", 1.25],
        ["plot", 0.55],
      ] as const)
        for (let back = 1; back <= 12; back++)
          await this.client.query(
            `insert into locality_price (locality_id, month, type, intent, record_count, median_paise_per_sqft)
             values ($1, (date_trunc('month', now()) - make_interval(months => $2))::date, $3, 'sale', $4, $5) on conflict do nothing`,
            [
              place,
              back,
              type,
              from(32, 90),
              Math.round(rate * share * (1 - back * 0.005 + (chance() - 0.5) * 0.02)) * 100,
            ],
          );
    }
  }

  /** The database writes the history itself, with today's date. Only its owner can give it the right one, and earlier prices. */
  async history() {
    await this.client.query("set local session_replication_role = replica");
    await this.client.query(
      "update price_history h set recorded_at = o.published_at from offer o where o.id = h.offer_id and o.published_at < h.recorded_at",
    );
    await this.client.query(
      "update offer_event e set recorded_at = o.published_at from offer o where o.id = e.offer_id and o.published_at < e.recorded_at",
    );
    for (const { id, paise, days } of this.offers) {
      if (days < 20 || !often(0.3)) continue;
      await this.client.query(
        "update price_history set recorded_at = now() - make_interval(days => $2) where offer_id = $1",
        [id, from(3, days - 10)],
      );
      await this.client.query(
        "insert into price_history (offer_id, price_paise, recorded_at) values ($1, $2, now() - make_interval(days => $3))",
        [id, step(paise * (1.03 + chance() * 0.05), paise > 100_000_000 ? 2_500_000 : 50_000), days],
      );
    }
    await this.client.query("set local session_replication_role = origin");
  }

  /** The people and houses of the small demonstration get plain names, so that they do not stand out. */
  async rename() {
    const names = ["Anil Verma", "Kavita Sahu", "Rohan Agrawal", "Priya Nair", "Meena Tiwari", "Suresh Patel"];
    for (const [index, [, old]] of Object.values(DEMO_PEOPLE).slice(0, names.length).entries())
      await this.client.query("update account set display_name = $2 where display_name = $1", [old, names[index]]);
    await this.client.query(
      `update property set typed_address = upper(substr(typed_address, 15, 1)) || substr(typed_address, 16),
         project_name = case when type = 'project' then (select name_en || ' Gardens' from locality where id = locality_id) end where typed_address like 'Demonstration %'`,
    );
    await this.client.query(
      "update offer set description = replace(description, 'Demonstration only. ', '') where description like 'Demonstration only. %'",
    );
  }
}
