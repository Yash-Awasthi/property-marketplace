import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";
import sharp from "sharp";
import { encrypt, keyedHash, sha256 } from "./crypto.ts";
import { demoPhoto, photosOf } from "./demo-photos.ts";
import { polygonText } from "./geo.ts";
import { readPlaces, searchKeys } from "./place-file.ts";
import { NOTICE_VERSION } from "./settings.ts";

/**
 * Invented people and properties for a development copy. Sign in with the numbers
 * below: the code appears in the terminal, and on the sign-in page in development.
 */
export const DEMO_PEOPLE = {
  owner: ["+919000000001", "Demo Owner"],
  broker: ["+919000000002", "Demo Broker"],
  builder: ["+919000000003", "Demo Builder"],
  buyer: ["+919000000004", "Demo Buyer"],
  reviewer: ["+919000000005", "Demo Reviewer"],
  secondReviewer: ["+919000000006", "Demo Second Reviewer"],
  admin: ["+919000000007", "Yash"],
  secondAdmin: ["+919000000008", "Swastik"],
} as const;
type Who = keyof typeof DEMO_PEOPLE;

/** Stands for what people typed. A test of the Hindi pages marks it, to tell it from the words of the pages. */
const typed = (text: string) => (process.env.DEMO_MARK ? `⟦${text}⟧` : text);

interface Sample {
  type: string;
  place: string;
  address: string;
  area: number;
  bedrooms?: number;
  details?: Record<string, unknown>;
  offset: [number, number];
  offers: { who: Who; role: string; intent: "sale" | "rent"; lakh?: number; monthly?: number; text: string }[];
}

const SAMPLES: Sample[] = [
  {
    type: "home",
    place: "Shankar Nagar",
    address: "Demonstration house, Lane 3, Shankar Nagar, Raipur",
    area: 1450,
    bedrooms: 3,
    offset: [0.002, 0.001],
    details: {
      bathrooms: 2,
      facing: "e",
      furnishing: "part",
      builtYear: 2014,
      parking: 1,
      water: "both",
      electricity: true,
    },
    offers: [
      {
        who: "owner",
        role: "owner",
        intent: "sale",
        lakh: 62,
        text: "Demonstration only. A quiet lane near the park.",
      },
      { who: "broker", role: "broker", intent: "sale", lakh: 63.5, text: "Demonstration only. Visits on weekends." },
    ],
  },
  {
    type: "flat",
    place: "Telibandha",
    address: "Demonstration flat, Lake View, Telibandha, Raipur",
    area: 1180,
    bedrooms: 2,
    offset: [-0.003, 0.002],
    details: {
      bathrooms: 2,
      floor: 4,
      totalFloors: 9,
      furnishing: "none",
      builtYear: 2019,
      parking: 1,
      identity: { building: "Lake View", tower: "B" },
    },
    offers: [
      { who: "owner", role: "owner", intent: "sale", lakh: 54, text: "Demonstration only. Fourth floor with a lift." },
      {
        who: "owner",
        role: "owner",
        intent: "rent",
        monthly: 18000,
        text: "Demonstration only. Family or working people.",
      },
    ],
  },
  {
    type: "plot",
    place: "Saddu",
    address: "Demonstration plot, near the ring road, Saddu, Raipur",
    area: 1800,
    offset: [0.004, -0.004],
    details: {
      landUse: "residential",
      diverted: true,
      roadWidthFt: 30,
      facing: "n",
      water: "borewell",
      electricity: true,
      identity: { khasra: "214/3", plot: "17" },
    },
    offers: [
      {
        who: "owner",
        role: "owner",
        intent: "sale",
        lakh: 27,
        text: "Demonstration only. Corner plot on a 30 foot road.",
      },
    ],
  },
  {
    type: "farmland",
    place: "Mandir Hasaud",
    address: "Demonstration field, canal side, Mandir Hasaud, Raipur",
    area: 87120,
    offset: [0.01, 0.012],
    details: {
      landUse: "agricultural",
      diverted: false,
      water: "borewell",
      electricity: true,
      identity: { khasra: "88/2" },
    },
    offers: [
      {
        who: "owner",
        role: "owner",
        intent: "sale",
        lakh: 96,
        text: "Demonstration only. Two acres beside the canal.",
      },
    ],
  },
  {
    type: "building",
    place: "Pandri",
    address: "Demonstration building, Main road, Pandri, Raipur",
    area: 5200,
    offset: [-0.002, -0.001],
    details: { totalFloors: 3, builtYear: 2008, parking: 6 },
    offers: [
      {
        who: "broker",
        role: "broker",
        intent: "sale",
        lakh: 310,
        text: "Demonstration only. Shops below, homes above.",
      },
    ],
  },
  {
    type: "commercial_unit",
    place: "Civil Lines",
    address: "Demonstration office, Civil Lines, Raipur",
    area: 760,
    offset: [0.001, 0.003],
    details: { floor: 2, totalFloors: 5, furnishing: "full", identity: { building: "Trade House" } },
    offers: [
      { who: "broker", role: "broker", intent: "rent", monthly: 32000, text: "Demonstration only. Ready to use." },
    ],
  },
  {
    type: "project",
    place: "Nava Raipur",
    address: "Demonstration project, Sector 27, Nava Raipur",
    area: 140000,
    offset: [0.004, 0.006],
    details: { totalUnits: 96, readyBy: "2028-06-30", identity: { reraNumber: "DEMO-0000" } },
    offers: [
      {
        who: "builder",
        role: "builder",
        intent: "sale",
        lakh: 48,
        text: "Demonstration only. Homes from two bedrooms.",
      },
    ],
  },
  {
    type: "home",
    place: "Amlidih",
    address: "Demonstration house, Near the school, Amlidih, Raipur",
    area: 1000,
    bedrooms: 2,
    offset: [0.002, -0.002],
    details: { bathrooms: 1, furnishing: "none", builtYear: 2010, water: "municipal", electricity: true },
    offers: [
      {
        who: "owner",
        role: "owner",
        intent: "rent",
        monthly: 11000,
        text: "Demonstration only. Ground floor with a small yard.",
      },
    ],
  },
  {
    type: "home",
    place: "Civil Lines",
    address: "Demonstration house, Garden Road, Civil Lines, Raipur",
    area: 2100,
    bedrooms: 4,
    offset: [0.003, -0.002],
    offers: [
      { who: "owner", role: "owner", intent: "sale", lakh: 118, text: "Demonstration only. Two floors with a garden." },
    ],
  },
  {
    type: "flat",
    place: "Shankar Nagar",
    address: "Demonstration flat, Green Court, Shankar Nagar, Raipur",
    area: 1520,
    bedrooms: 3,
    offset: [-0.003, -0.003],
    offers: [
      {
        who: "broker",
        role: "broker",
        intent: "rent",
        monthly: 24000,
        text: "Demonstration only. Three bedrooms, partly furnished.",
      },
    ],
  },
  {
    type: "flat",
    place: "Amlidih",
    address: "Demonstration flat, Sunrise Block, Amlidih, Raipur",
    area: 690,
    bedrooms: 1,
    offset: [-0.002, 0.003],
    offers: [
      { who: "owner", role: "owner", intent: "sale", lakh: 23, text: "Demonstration only. A compact first home." },
    ],
  },
  {
    type: "plot",
    place: "Amlidih",
    address: "Demonstration plot, School Road, Amlidih, Raipur",
    area: 1200,
    offset: [0.005, 0.004],
    details: { landUse: "residential", diverted: true, roadWidthFt: 24, identity: { khasra: "301/5", plot: "8" } },
    offers: [
      {
        who: "broker",
        role: "broker",
        intent: "sale",
        lakh: 19.5,
        text: "Demonstration only. Level plot with a road in front.",
      },
    ],
  },
  {
    type: "commercial_unit",
    place: "Telibandha",
    address: "Demonstration shop, Market Lane, Telibandha, Raipur",
    area: 320,
    offset: [0.003, -0.003],
    offers: [
      {
        who: "owner",
        role: "owner",
        intent: "rent",
        monthly: 21000,
        text: "Demonstration only. Ground floor shop facing the road.",
      },
    ],
  },
  {
    type: "building",
    place: "Shankar Nagar",
    address: "Demonstration building, Corner Road, Shankar Nagar, Raipur",
    area: 3800,
    offset: [-0.001, 0.004],
    offers: [
      {
        who: "owner",
        role: "owner",
        intent: "sale",
        lakh: 240,
        text: "Demonstration only. Whole building with parking.",
      },
    ],
  },
  {
    type: "project",
    place: "Saddu",
    address: "Demonstration project, Plot 4, Saddu, Raipur",
    area: 65000,
    offset: [-0.005, 0.003],
    details: { totalUnits: 48, readyBy: "2028-12-31", identity: { reraNumber: "DEMO-0001" } },
    offers: [
      {
        who: "builder",
        role: "builder",
        intent: "sale",
        lakh: 36,
        text: "Demonstration only. Two and three bedroom homes.",
      },
    ],
  },
  {
    type: "project",
    place: "Mandir Hasaud",
    address: "Demonstration project, East Side, Mandir Hasaud, Raipur",
    area: 98000,
    offset: [-0.008, -0.006],
    details: { totalUnits: 56, readyBy: "2028-12-31", identity: { reraNumber: "DEMO-0002" } },
    offers: [
      {
        who: "builder",
        role: "builder",
        intent: "sale",
        lakh: 29,
        text: "Demonstration only. Homes around an open court.",
      },
    ],
  },
];

/** The towns of the assembly seats stand in for the official list of places, on a developer's computer only. */
async function addSeats(client: pg.Client) {
  const file = new URL("../places/chhattisgarh-seats.csv", import.meta.url);
  for (const place of readPlaces("locality", await readFile(file, "utf8"))) {
    await client.query(
      `insert into locality (official_code, state_code, district, name_en, name_hi, aliases, latitude, longitude,
         radius_km, search_keys, kind, parent_id, provisional)
       select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, id, true from locality where official_code = $12
       on conflict do nothing`,
      [
        place.code,
        place.state,
        place.district,
        place.nameEn,
        place.nameHi,
        place.aliases,
        place.latitude,
        place.longitude,
        place.radiusKm,
        searchKeys([place.nameEn, place.nameHi]),
        place.kind,
        place.parent,
      ],
    );
  }
}

/** Photos in the sizes that the site shows, as the worker makes them. */
export async function addPictures(client: pg.Client, filesDir: string, offerId: string, index: number, type: string) {
  const made = await Promise.all(
    Array.from({ length: photosOf(type) }, async (_, view) => {
      const id = crypto.randomUUID();
      const picture = await demoPhoto(index, view, type).webp({ quality: 90, effort: 1 }).toBuffer();
      const folder = join(filesDir, "public", id);
      await mkdir(folder, { recursive: true });
      const variants = await Promise.all(
        [480, 960, 1200].map(async (width) => {
          await sharp(picture)
            .resize(width)
            .webp({ quality: width === 480 ? 58 : 74, effort: 2 })
            .toFile(join(folder, `${width}.webp`));
          return { width, height: (width * 3) / 4, url: `/v1/files/${id}/${width}.webp` };
        }),
      );
      return { id, variants: JSON.stringify(variants), view, hash: sha256(picture) };
    }),
  );
  for (const { id, variants, view, hash } of made) {
    await client.query(
      "insert into media (id, offer_id, kind, state, variants, position, sha256, label) values ($1, $2, 'photo', 'ready', $3, $4, $5, $6)",
      [id, offerId, variants, view, hash, typed("Demonstration photo")],
    );
  }
}

export async function addDemo(ownerUrl: string, filesDir: string): Promise<void> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    const { rowCount } = await client.query("select 1 from account limit 1");
    if (rowCount) return;
    await client.query("begin");
    await addSeats(client);
    const ids = {} as Record<Who, string>;
    const verified = (accountId: string, kind: string, reference: string | null) =>
      client.query(
        "insert into verification (account_id, kind, reference, provider, result, checked_at, expires_at) values ($1, $2, $3, $4, 'passed', now(), now() + interval '1 year')",
        [accountId, kind, reference, typed("demonstration")],
      );
    for (const [who, [phone, name]] of Object.entries(DEMO_PEOPLE) as [Who, readonly [string, string]][]) {
      const { rows } = await client.query(
        `insert into account (phone_hash, phone_encrypted, display_name, language, adult_confirmed_at, created_at)
         values ($1, $2, $3, 'en', now(), now() - interval '40 days') returning id`,
        [keyedHash(phone), encrypt(phone), typed(name)],
      );
      ids[who] = rows[0].id;
      const roles =
        { reviewer: ["reviewer"], secondReviewer: ["reviewer"], admin: ["admin"], secondAdmin: ["admin"] }[
          who as string
        ] ?? [];
      for (const role of ["member", ...roles]) {
        await client.query("insert into account_role (account_id, role) values ($1, $2)", [ids[who], role]);
      }
      await client.query(
        `insert into consent (account_id, purpose, notice_version, language, given) values ($1, 'service', '${NOTICE_VERSION}', 'en', true)`,
        [ids[who]],
      );
    }
    for (const [who, kinds] of [
      ["owner", ["identity"]],
      ["buyer", ["identity"]],
      ["broker", ["identity", "rera_agent"]],
      ["builder", ["identity", "business"]],
    ] as const) {
      for (const kind of kinds) await verified(ids[who], kind, kind === "rera_agent" ? typed("DEMO-AGENT") : null);
    }
    for (const { details } of SAMPLES) {
      const number = (details as { identity?: { reraNumber?: string } } | undefined)?.identity?.reraNumber;
      if (number) await verified(ids.builder, "rera_project", typed(number));
    }
    const { rows: rules } = await client.query(
      "select id from state_rule_set where state_code = 'CG' order by version desc limit 1",
    );

    for (const [index, sample] of SAMPLES.entries()) {
      const { rows: places } = await client.query("select id, latitude, longitude from locality where name_en = $1", [
        sample.place,
      ]);
      const place = places[0];
      const [latitude, longitude] = [place.latitude + sample.offset[0], place.longitude + sample.offset[1]];
      const land = sample.type === "plot" || sample.type === "farmland";
      const half = Math.sqrt(sample.area / 10.7639) / 2 / 111_200;
      const ring: [number, number][] = [
        [longitude - half * 1.07, latitude - half],
        [longitude + half * 1.07, latitude - half],
        [longitude + half * 1.07, latitude + half],
        [longitude - half * 1.07, latitude + half],
      ];
      const identity = (sample.details as { identity?: Record<string, string> } | undefined)?.identity;
      const marked =
        identity && Object.fromEntries(Object.entries(identity).map(([key, value]) => [key, typed(value)]));
      const { rows } = await client.query(
        `insert into property (type, state_code, locality_id, typed_address, pin_code, latitude, longitude, location_from, area_sqft, bedrooms, details, boundary, boundary_geojson)
         values ($1, 'CG', $2, $3, '492001', $4, $5, 'map', $6, $7, $8, $9, $10) returning id`,
        [
          sample.type,
          place.id,
          typed(sample.address),
          latitude,
          longitude,
          sample.area,
          sample.bedrooms ?? null,
          { ...sample.details, ...(marked && { identity: marked }), demonstration: true },
          land ? polygonText(ring) : null,
          land ? { type: "Polygon", coordinates: [[...ring, ring[0]]] } : null,
        ],
      );
      const propertyId = rows[0].id;
      if (sample.type === "project") {
        await client.query("update property set project_name = $2 where id = $1", [
          propertyId,
          typed(sample.address.split(",")[0]!),
        ]);
      }
      await client.query("insert into property_identity values ($1, 'municipal', $2)", [`demo|${index}`, propertyId]);

      for (const offer of sample.offers) {
        const rent = offer.intent === "rent";
        const price = rent ? offer.monthly! * 100 : Math.round(offer.lakh! * 100_000) * 100;
        const { rows: made } = await client.query(
          `insert into offer (property_id, seller_id, seller_role, intent, status, price_paise, deposit_paise, maintenance_paise, brokerage_paise,
             available_from, notice_period_days, description, tribal_land, rule_set_id, authority_checked_at, published_at, availability_confirmed_at, public_place_agreed_at, public_place_text,
             ownership, ownership_at)
           values ($1, $2, $3, $4, 'live', $5, $6, $7, 0, $8, $9, $10, 'no', $11, now(), now() - make_interval(days => $12), now(), now(), 'demo',
             $13, case when $13::jsonb is not null then now() end) returning id`,
          [
            propertyId,
            ids[offer.who],
            offer.role,
            offer.intent,
            price,
            rent ? price * 2 : null,
            rent ? 1_000_00 : null,
            rent ? new Date(Date.now() + 14 * 86_400_000) : null,
            rent ? 30 : null,
            typed(offer.text),
            rules[0].id,
            index + 1,
            rent || sample.type === "project"
              ? null
              : { allAgree: "yes", ownerDied: "no", loan: index % 3 ? "no" : "yes", courtCase: "no" },
          ],
        );
        const offerId = made[0].id;
        const papers = {
          owner: ["title"],
          representative: ["power_of_attorney", "title"],
          broker: ["owner_consent", "title"],
          builder: [sample.type === "project" ? "rera_project" : "title"],
        }[offer.role as string]!;
        for (const kind of papers) {
          await client.query(
            "insert into authority (offer_id, kind, granted_by, result, checked_at) values ($1, $2, $3, 'passed', now())",
            [offerId, kind, offer.role === "broker" ? ids.owner : null],
          );
        }
        if (land) {
          await client.query(
            "insert into live_video_check (offer_id, reviewer_id, completed_at, result, expires_at) values ($1, $2, now(), 'passed', now() + interval '1 year')",
            [offerId, ids.reviewer],
          );
          await client.query(
            "insert into site_visit (offer_id, staff_id, visited_at, latitude, longitude, result, expires_at) values ($1, $2, now(), $3, $4, 'passed', now() + interval '1 year')",
            [offerId, ids.reviewer, latitude, longitude],
          );
        }
        await addPictures(client, filesDir, offerId, index, sample.type);
      }
    }
    // One under dispute, to show what buyers then see.
    await client.query("update property set status = 'frozen' where typed_address = $1", [
      typed("Demonstration house, Garden Road, Civil Lines, Raipur"),
    ]);
    await client.query("commit");
    console.log(`Demonstration data added. Sign in with ${DEMO_PEOPLE.owner[0]} to ${DEMO_PEOPLE.secondAdmin[0]}.`);
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    await client.end();
  }
}
