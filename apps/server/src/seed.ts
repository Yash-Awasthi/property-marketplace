import pg from "pg";
import { soundKey } from "./names.ts";
import type { StateRules } from "./state-rules.ts";

type Row = [english: string, hindi: string, latitude: number, longitude: number, radiusKm: number, aliases?: string[]];

/**
 * Starting places. Positions are approximate and codes are provisional:
 * replace both with the official village and ward list before opening.
 */
const DISTRICTS: Record<string, Row[]> = {
  Raipur: [
    ["Shankar Nagar", "शंकर नगर", 21.2497, 81.663, 2.5],
    ["Telibandha", "तेलीबांधा", 21.2405, 81.664, 2.5],
    ["Devendra Nagar", "देवेंद्र नगर", 21.256, 81.648, 2],
    ["Pandri", "पंडरी", 21.26, 81.653, 2],
    ["Mowa", "मोवा", 21.273, 81.672, 2.5],
    ["Saddu", "सड्डू", 21.29, 81.69, 3],
    ["Kachna", "कचना", 21.268, 81.708, 3],
    ["Labhandih", "लभांडीह", 21.237, 81.699, 3],
    ["Kota", "कोटा", 21.256, 81.605, 2],
    ["Tatibandh", "टाटीबंध", 21.256, 81.575, 3],
    ["Kabir Nagar", "कबीर नगर", 21.263, 81.581, 2],
    ["Samta Colony", "समता कॉलोनी", 21.244, 81.623, 1.5],
    ["Civil Lines", "सिविल लाइन्स", 21.243, 81.644, 2],
    ["Amlidih", "अमलीडीह", 21.218, 81.668, 2.5],
    ["Santoshi Nagar", "संतोषी नगर", 21.219, 81.648, 2],
    ["Bhatagaon", "भाटागांव", 21.216, 81.635, 2.5],
    ["Khamtarai", "खमतराई", 21.283, 81.635, 2.5],
    ["Birgaon", "बीरगांव", 21.301, 81.629, 3.5],
    ["Vidhan Sabha Road", "विधानसभा रोड", 21.31, 81.71, 4],
    ["Dunda", "डूंडा", 21.19, 81.66, 3],
    ["Mana", "माना", 21.18, 81.73, 4],
    ["Mandir Hasaud", "मंदिर हसौद", 21.211, 81.78, 5],
    ["Nava Raipur", "नवा रायपुर", 21.161, 81.787, 10, ["Naya Raipur", "Atal Nagar", "अटल नगर"]],
    ["Abhanpur", "अभनपुर", 21.057, 81.74, 6],
    ["Arang", "आरंग", 21.196, 81.969, 6],
  ],
  Durg: [
    ["Durg", "दुर्ग", 21.19, 81.284, 6],
    ["Bhilai", "भिलाई", 21.209, 81.378, 8],
  ],
  Bilaspur: [["Bilaspur", "बिलासपुर", 22.079, 82.139, 9]],
  Korba: [["Korba", "कोरबा", 22.359, 82.75, 9]],
  Raigarh: [["Raigarh", "रायगढ़", 21.897, 83.395, 8]],
  Rajnandgaon: [["Rajnandgaon", "राजनांदगांव", 21.097, 81.029, 7]],
  Dhamtari: [["Dhamtari", "धमतरी", 20.707, 81.549, 6]],
  Mahasamund: [["Mahasamund", "महासमुंद", 21.107, 82.098, 6]],
  Bastar: [["Jagdalpur", "जगदलपुर", 19.074, 82.008, 7]],
  Surguja: [["Ambikapur", "अंबिकापुर", 23.118, 83.195, 7]],
};

const PLACES: [kind: string, english: string, hindi: string, latitude: number, longitude: number][] = [
  ["rail", "Raipur Junction", "रायपुर जंक्शन", 21.2567, 81.629],
  ["bus", "Inter-State Bus Terminal, Bhatagaon", "अंतरराज्यीय बस टर्मिनल, भाटागांव", 21.213, 81.633],
  ["hospital", "AIIMS Raipur", "एम्स रायपुर", 21.2562, 81.579],
  ["college", "NIT Raipur", "एनआईटी रायपुर", 21.2497, 81.605],
  ["college", "Pt. Ravishankar Shukla University", "पं. रविशंकर शुक्ल विश्वविद्यालय", 21.244, 81.596],
  ["office", "Mantralaya, Nava Raipur", "मंत्रालय, नवा रायपुर", 21.159, 81.788],
];

export const chhattisgarh: StateRules = {
  name: { en: "Chhattisgarh", hi: "छत्तीसगढ़" },
  deposit: { months: 3, districts: Object.keys(DISTRICTS) },
  smallestFarmSqft: 2178,
  tribalLandReview: true,
  stampDutyPercent: { standard: 5, women: 4 },
  registrationPercent: 4,
  papers: [
    { kind: "deed", for: "land", en: "Registered deed", hi: "पंजीकृत विक्रय पत्र (रजिस्ट्री)" },
    { kind: "b1", for: "land", en: "B-1 (list of owners)", hi: "बी-1 (खतौनी)" },
    { kind: "p2", for: "land", en: "P-II (khasra record)", hi: "पी-II (खसरा)" },
    { kind: "land_map", for: "land", en: "Land map", hi: "ज़मीन का नक्शा" },
    {
      kind: "diversion",
      for: "land",
      en: "Diversion order, if it is not farmland",
      hi: "डायवर्सन आदेश, यदि खेती की ज़मीन नहीं है",
    },
    {
      kind: "encumbrance",
      for: "land",
      en: "Search report of earlier sales and loans",
      hi: "पुरानी बिक्री और कर्ज़ की खोज रिपोर्ट",
    },
    { kind: "deed", for: "building", en: "Registered deed", hi: "पंजीकृत विक्रय पत्र (रजिस्ट्री)" },
    { kind: "building_permission", for: "building", en: "Building permission", hi: "भवन निर्माण अनुमति" },
    { kind: "tax_receipt", for: "building", en: "Latest property tax receipt", hi: "संपत्ति कर की नई रसीद" },
    {
      kind: "encumbrance",
      for: "building",
      en: "Search report of earlier sales and loans",
      hi: "पुरानी बिक्री और कर्ज़ की खोज रिपोर्ट",
    },
  ],
  farmlandBuyers: {
    en: "Rules can limit who may buy farmland, by residence, occupation or tribe. We have not confirmed them for your case. Ask a lawyer or the tehsil office before you pay anything.",
    hi: "खेती की ज़मीन कौन खरीद सकता है, इस पर निवास, पेशे या जनजाति के नियम हो सकते हैं। आपके मामले के लिए हमने इनकी पुष्टि नहीं की है। पैसे देने से पहले वकील या तहसील कार्यालय से पूछें।",
  },
  reminders: {
    sale: {
      en: [
        "Check the seller's name on the land record and the registered deed.",
        "Pay only by bank transfer to the person named on the deed.",
      ],
      hi: ["भूमि रिकॉर्ड और रजिस्ट्री में विक्रेता का नाम जाँचें।", "भुगतान केवल रजिस्ट्री में दर्ज व्यक्ति के बैंक खाते में करें।"],
    },
    rent: {
      en: [
        "Make a written, notarised rent agreement.",
        "Give the police notice of a new tenant within 7 days.",
        "Never pay for a visit, a gate pass or a token before you have seen the place.",
      ],
      hi: [
        "लिखित और नोटरी किया हुआ किरायानामा बनाएँ।",
        "नए किरायेदार की सूचना 7 दिन के भीतर पुलिस को दें।",
        "जगह देखने से पहले विज़िट, गेट पास या टोकन के लिए पैसे न दें।",
      ],
    },
    land: {
      en: [
        "Check B-1, P-II and the map on Bhuiyan, and get certified copies.",
        "Ask whether the land was ever held by a tribal owner.",
      ],
      hi: ["भुइयाँ पर बी-1, पी-II और नक्शा जाँचें और प्रमाणित प्रति लें।", "पूछें कि क्या ज़मीन कभी आदिवासी मालिक के नाम थी।"],
    },
  },
};

const slug = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, "-");

/** Adds the starting places and the first rule set. Safe to run again. */
export async function seed(ownerUrl: string, openForDevelopment: boolean): Promise<void> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    await client.query("begin");
    for (const [district, rows] of Object.entries(DISTRICTS)) {
      for (const [english, hindi, latitude, longitude, radius, aliases = []] of rows) {
        await client.query(
          `insert into locality (official_code, state_code, district, name_en, name_hi, aliases, latitude, longitude, radius_km, search_keys)
           values ($1, 'CG', $2, $3, $4, $5, $6, $7, $8, $9)
           on conflict (official_code) do update set aliases = excluded.aliases, search_keys = excluded.search_keys`,
          [
            `provisional-cg-${slug(district)}-${slug(english)}`,
            district,
            english,
            hindi,
            aliases,
            latitude,
            longitude,
            radius,
            [...new Set([english, hindi, ...aliases].map(soundKey))].join(" "),
          ],
        );
      }
    }
    for (const [kind, english, hindi, latitude, longitude] of PLACES) {
      await client.query(
        `insert into place (kind, name_en, name_hi, latitude, longitude, source)
         select $1, $2::text, $3, $4, $5, 'approximate position, to be checked'
         where not exists (select 1 from place where name_en = $2::text)`,
        [kind, english, hindi, latitude, longitude],
      );
    }
    // Opening a state needs a lawyer's review, so only a development copy starts open.
    await client.query(
      `insert into state_rule_set (state_code, version, open_to_public, rules, sources, reviewed_by, effective_from)
       values ('CG', 1, $1, $2, $3, $4, '2026-01-01') on conflict do nothing`,
      [
        openForDevelopment,
        chhattisgarh,
        JSON.stringify([
          { title: "Chhattisgarh Rent Control Act, 2011", note: "read in a copy of the Act" },
          { title: "Paramjit Singh Suri judgment, 2022", url: "https://indiankanoon.org/doc/101396586/" },
          { title: "News reports on the 5 decimal rule, stamp duty and registration fee", note: "to be confirmed" },
        ]),
        openForDevelopment ? "Development only. Not reviewed by a lawyer" : null,
      ],
    );
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    await client.end();
  }
}
