import { expect, test } from "vitest";
import { clean, type Find, type Named, type Understood, understand } from "../../src/modules/search/words.ts";
import { soundsOf } from "../../src/names.ts";

const LANDMARKS = [
  { id: "aiims", at: [81.579, 21.2562], names: ["AIIMS Raipur", "एम्स रायपुर", "AIIMS", "एम्स"] },
  { id: "junction", at: [81.629, 21.2567], names: ["Raipur Junction", "रायपुर जंक्शन"] },
  { id: "nit", at: [81.605, 21.2497], names: ["NIT Raipur", "एनआईटी रायपुर", "NIT", "एनआईटी"] },
] as const;

const PLACES: [id: string, kind: Named["kind"], above: string[], ...names: string[]][] = [
  ["cg", "state", [], "Chhattisgarh", "छत्तीसगढ़"],
  ["district", "district", ["cg"], "Raipur District", "रायपुर ज़िला"],
  ["raipur", "city", ["district", "cg"], "Raipur", "रायपुर"],
  ["nava", "city", ["district", "cg"], "Nava Raipur", "नवा रायपुर", "Naya Raipur", "Atal Nagar", "नया रायपुर"],
  ["bhilai", "city", ["cg"], "Bhilai", "भिलाई"],
  ["durg", "city", ["cg"], "Durg", "दुर्ग"],
  ["shankar", "locality", ["raipur", "district", "cg"], "Shankar Nagar", "शंकर नगर"],
  ["shankar2", "locality", ["bhilai", "cg"], "Shankar Nagar", "शंकर नगर"],
  ["teli", "locality", ["raipur", "district", "cg"], "Telibandha", "तेलीबांधा"],
  ["tati", "locality", ["raipur", "district", "cg"], "Tatibandh", "टाटीबंध"],
  ["samta", "locality", ["raipur", "district", "cg"], "Samta Colony", "समता कॉलोनी"],
  ["civil", "locality", ["raipur", "district", "cg"], "Civil Lines", "सिविल लाइन्स"],
  ["mowa", "locality", ["raipur", "district", "cg"], "Mowa", "मोवा"],
  ["kota", "locality", ["raipur", "district", "cg"], "Kota", "कोटा"],
  ["road", "locality", ["raipur", "district", "cg"], "Vidhan Sabha Road", "विधानसभा रोड"],
  ["rajendra", "locality", ["raipur", "district", "cg"], "New Rajendra Nagar", "न्यू राजेंद्र नगर"],
];

/** As `findNamed` asks the database. */
const find: Find = async (names, sounds) => {
  const at = { latitude: 21, longitude: 81 };
  const places = PLACES.flatMap(([id, kind, above, ...all]) => {
    const sounding = all.some((name) => soundsOf(name).some((sound) => sounds.includes(sound)));
    return all
      .filter((name) => sounding || names.includes(clean(name)))
      .map((name) => ({ id, kind, above, name, ...at }));
  });
  const landmarks = LANDMARKS.flatMap(({ id, at: [longitude, latitude], names: all }) =>
    all
      .filter((name) => names.includes(clean(name)))
      .map((name) => ({ id, kind: "landmark" as const, above: [], name, longitude, latitude })),
  );
  return [...places, ...landmarks];
};

// Prices in paise.
const L = (lakh: number) => String(Math.round(lakh * 1e7));
const C = (crore: number) => String(Math.round(crore * 1e9));
const R = (rupees: number) => String(rupees * 100);
const AIIMS = { near: "81.579,21.2562", within: "3" };
const JUNCTION = { near: "81.629,21.2567", within: "3" };
const NIT = { near: "81.605,21.2497", within: "3" };

const CASES: [string, Understood][] = [
  // English
  ["2 bhk shankar nagar under 40 lakh", { beds: "2", locality: "shankar,shankar2", maxPrice: L(40) }],
  ["3 BHK flat in Telibandha", { beds: "3", type: "flat", locality: "teli" }],
  ["flat for rent in mowa", { type: "flat", intent: "rent", locality: "mowa" }],
  ["house for sale in Raipur", { type: "home", intent: "sale", locality: "raipur" }],
  ["plot in Nava Raipur", { type: "plot", locality: "nava" }],
  ["plot in naya raipur under 25 lakh", { type: "plot", locality: "nava", maxPrice: L(25) }],
  ["Raipur", { locality: "raipur" }],
  ["shankarnagar", { locality: "shankar,shankar2" }],
  ["shankar nagar raipur", { locality: "shankar" }],
  ["shankar nagar bhilai", { locality: "shankar2" }],
  ["2bhk flat tatibandh", { beds: "2", type: "flat", locality: "tati" }],
  ["2BHK under 30L", { beds: "2", maxPrice: L(30) }],
  ["1 bhk rent under 8000", { beds: "1", intent: "rent", maxPrice: R(8000) }],
  ["rent 15k 2 bhk", { intent: "rent", maxPrice: R(15000), beds: "2" }],
  ["flat under Rs 45,00,000", { type: "flat", maxPrice: R(4500000) }],
  ["flat above 1 crore", { type: "flat", minPrice: C(1) }],
  ["villa over 1.5 cr", { type: "home", minPrice: C(1.5) }],
  ["house between 20 and 30 lakh", { type: "home", minPrice: L(20), maxPrice: L(30) }],
  ["house 20 to 30 lakh", { type: "home", minPrice: L(20), maxPrice: L(30) }],
  ["house 20-30 lakh", { type: "home", minPrice: L(20), maxPrice: L(30) }],
  ["flat 50 lakh to 1 crore", { type: "flat", minPrice: L(50), maxPrice: C(1) }],
  ["budget 40 lakh", { maxPrice: L(40) }],
  ["40 lakh flat", { maxPrice: L(40), type: "flat" }],
  ["1 crore 20 lakh house", { maxPrice: L(120), type: "home" }],
  ["minimum 60 lakh", { minPrice: L(60) }],
  ["at least 2 crore", { minPrice: C(2) }],
  ["upto 75 lacs", { maxPrice: L(75) }],
  ["less than 35 lakhs", { maxPrice: L(35) }],
  ["20 lakh and above", { minPrice: L(20) }],
  ["30 lakh+", { minPrice: L(30) }],
  ["₹ 50 lakh max", { maxPrice: L(50) }],
  ["plot 1200 sqft", { type: "plot", minArea: "1200" }],
  ["plot under 1500 sq ft", { type: "plot", maxArea: "1500" }],
  ["plot 1000 to 2000 square feet", { type: "plot", minArea: "1000", maxArea: "2000" }],
  ["land above 1 acre", { type: "plot", minArea: "43560" }],
  ["agricultural land 2 acres", { type: "farmland", minArea: "87120" }],
  ["farmland in Durg", { type: "farmland", locality: "durg" }],
  ["shop on rent civil lines", { type: "commercial_unit", intent: "rent", locality: "civil" }],
  ["office space in Samta Colony", { type: "commercial_unit", locality: "samta", words: "space" }],
  ["whole building for sale", { type: "building", intent: "sale" }],
  ["new projects in Bhilai", { type: "project", locality: "bhilai" }],
  ["flat or house in Kota", { type: "flat,home", locality: "kota" }],
  ["flat near AIIMS", { type: "flat", ...AIIMS }],
  ["2 bhk near Raipur Junction", { beds: "2", ...JUNCTION }],
  ["room for rent near nit", { intent: "rent", ...NIT }],
  ["2 rooms in Mowa", { beds: "2", locality: "mowa" }],
  ["3 bedroom house Vidhan Sabha Road", { beds: "3", type: "home", locality: "road" }],
  ["New Rajendra Nagar flats", { locality: "rajendra", type: "flat" }],
  ["owner flat no broker", { seller: "owner", type: "flat" }],
  ["plot from builder", { seller: "builder", type: "plot" }],
  ["broker listed house", { seller: "broker", type: "home", words: "listed" }],
  ["flat without brokerage in Telibandha", { seller: "owner", type: "flat", locality: "teli" }],
  ["2 or 3 bhk in mowa", { beds: "2,3", locality: "mowa" }],
  ["2+ bhk mowa", { bedrooms: "2", locality: "mowa" }],
  ["at least 2 bhk", { bedrooms: "2" }],
  ["minimum 2 bedrooms", { bedrooms: "2" }],
  ["2 to 4 bhk", { beds: "2,3,4" }],
  ["7 bhk", { beds: "5" }],
  ["कम से कम 2 बीएचके", { bedrooms: "2" }],
  ["bhk 3 telibandha", { beds: "3", locality: "teli" }],
  ["two bhk flat", { beds: "2", type: "flat" }],
  ["flat in mowa or kota", { type: "flat", locality: "mowa,kota" }],
  ["rent in raipur 10 thousand per month", { intent: "rent", locality: "raipur", maxPrice: R(10000) }],
  ["buy 2 bhk", { intent: "sale", beds: "2" }],
  ["resale flat", { intent: "sale", type: "flat" }],
  ["under 25000 rent", { maxPrice: R(25000), intent: "rent" }],
  ["3bhk atal nagar", { beds: "3", locality: "nava" }],
  ["2 bhk for rent under 15000/month", { beds: "2", intent: "rent", maxPrice: R(15000) }],
  ["flat 15000 a month rent", { type: "flat", intent: "rent", maxPrice: R(15000) }],
  ["flat 12000 हर महीने", { type: "flat", intent: "rent", maxPrice: R(12000) }],
  // The first number of a range is in a smaller unit when the unit of the second would turn the range around.
  ["flat 80 se 1 crore", { type: "flat", minPrice: L(80), maxPrice: C(1) }],
  ["80 to 1.2 crore", { minPrice: L(80), maxPrice: C(1.2) }],
  ["90 to 1 lakh rent", { minPrice: R(90000), maxPrice: L(1), intent: "rent" }],
  ["50 to 40 lakh", { minPrice: L(40), maxPrice: L(50) }],
  ["1 to 2 crore", { minPrice: C(1), maxPrice: C(2) }],
  // Names that only the properties have
  ["Lake View flat Telibandha", { type: "flat", locality: "teli", words: "lake view" }],
  ["Green Court", { words: "green court" }],
  ["Sunrise Heights 2 bhk", { beds: "2", words: "sunrise heights" }],
  ["flats by Demo Builder", { type: "flat", words: "demo builder" }],
  ["Market Lane shop", { type: "commercial_unit", words: "market lane" }],
  ["lane 3 shankar nagar", { locality: "shankar,shankar2", words: "lane 3" }],
  ["gurukul school road", { words: "gurukul school road" }],
  ["avanti vihar 2 bhk", { beds: "2", words: "avanti vihar" }],
  ["492001", { words: "492001" }],
  ["sector 27", { words: "sector 27" }],
  ["corner plot", { type: "plot", words: "corner" }],
  ["3rd floor flat", { type: "flat", words: "3rd floor" }],
  ["furnished flat", { type: "flat", words: "furnished" }],
  // Nothing to understand
  ["", {}],
  ["   ", {}],
  ["property", {}],
  ["show me properties", {}],
  ["I am looking for something", { words: "am something" }],
  ["???", {}],
  ["best property please", {}],
  ["mujhe property chahiye", {}],
  ["मुझे प्रॉपर्टी चाहिए", { words: "प्रॉपर्टी" }],
  ["कुछ भी दिखाओ", { words: "कुछ भी" }],
  ["!!! ...", {}],
  ["near me", {}],
  ["sasta accha", {}],
  ["नमस्ते", { words: "नमस्ते" }],
  ["hello", { words: "hello" }],
  ["do you have", { words: "do you have" }],
  ["under 40", { words: "under 40" }],
  ["40", { words: "40" }],
  ["lakh", { words: "lakh" }],
  ["in the city", {}],
  // Hindi
  ["शंकर नगर में 40 लाख तक 2 बीएचके", { locality: "shankar,shankar2", maxPrice: L(40), beds: "2" }],
  ["तेलीबांधा में किराए का फ्लैट", { locality: "teli", intent: "rent", type: "flat" }],
  ["रायपुर में मकान", { locality: "raipur", type: "home" }],
  ["नवा रायपुर में प्लॉट", { locality: "nava", type: "plot" }],
  ["नया रायपुर में 20 लाख से कम का प्लॉट", { locality: "nava", maxPrice: L(20), type: "plot" }],
  ["२ बीएचके फ़्लैट मोवा", { beds: "2", type: "flat", locality: "mowa" }],
  ["३ कमरे का घर", { beds: "3", type: "home" }],
  ["दो कमरे किराए पर", { beds: "2", intent: "rent" }],
  ["तीन बेडरूम का मकान बिक्री के लिए", { beds: "3", type: "home", intent: "sale" }],
  ["टाटीबंध में दुकान किराये पर", { locality: "tati", type: "commercial_unit", intent: "rent" }],
  ["सिविल लाइन्स में दफ्तर", { locality: "civil", type: "commercial_unit" }],
  ["दुर्ग में खेती की ज़मीन", { locality: "durg", type: "farmland" }],
  ["भिलाई में खेत", { locality: "bhilai", type: "farmland" }],
  ["रायपुर में ज़मीन", { locality: "raipur", type: "plot" }],
  ["50 लाख से ज्यादा का मकान", { minPrice: L(50), type: "home" }],
  ["1 करोड़ से ऊपर", { minPrice: C(1) }],
  ["20 से 30 लाख के बीच फ्लैट", { minPrice: L(20), maxPrice: L(30), type: "flat" }],
  ["20 लाख से 30 लाख तक", { minPrice: L(20), maxPrice: L(30) }],
  ["किराया 8 हज़ार तक", { intent: "rent", maxPrice: R(8000) }],
  ["12000 रुपये महीना", { maxPrice: R(12000), intent: "rent" }],
  ["कम से कम 25 लाख", { minPrice: L(25) }],
  ["ज्यादा से ज्यादा 60 लाख", { maxPrice: L(60) }],
  ["डेढ़ करोड़ का बंगला", { maxPrice: C(1.5), type: "home" }],
  ["ढाई लाख तक का प्लॉट", { maxPrice: L(2.5), type: "plot" }],
  ["बीस लाख में घर", { maxPrice: L(20), type: "home" }],
  ["साढ़े तीन लाख का भूखंड", { maxPrice: L(3.5), type: "plot" }],
  ["1500 वर्ग फुट का प्लॉट", { minArea: "1500", type: "plot" }],
  ["100 गज का प्लॉट", { minArea: "900", type: "plot" }],
  ["5 एकड़ खेत", { minArea: "217800", type: "farmland" }],
  ["एम्स के पास फ्लैट", { ...AIIMS, type: "flat" }],
  ["रायपुर जंक्शन के पास कमरा", { ...JUNCTION }],
  ["मालिक से सीधे फ्लैट", { seller: "owner", type: "flat", words: "सीधे" }],
  ["बिना ब्रोकर मकान", { seller: "owner", type: "home" }],
  ["बिल्डर से नया प्रोजेक्ट", { seller: "builder", type: "project" }],
  ["शंकरनगर", { locality: "shankar,shankar2" }],
  ["समता कॉलोनी में 2 कमरे वाला घर", { locality: "samta", beds: "2", type: "home" }],
  ["विधानसभा रोड", { locality: "road" }],
  ["अटल नगर में प्रोजेक्ट", { locality: "nava", type: "project" }],
  ["पूरी इमारत खरीदनी है", { type: "building", intent: "sale" }],
  ["ग्रीन कोर्ट शंकर नगर रायपुर", { locality: "shankar", words: "ग्रीन कोर्ट" }],
  // Hindi and English mixed, or Hindi in English letters
  [
    "shankar nagar me 2 bhk flat 40 lakh tak",
    { locality: "shankar,shankar2", beds: "2", type: "flat", maxPrice: L(40) },
  ],
  ["raipur mein makan", { locality: "raipur", type: "home" }],
  ["mowa me kiraye ka ghar", { locality: "mowa", intent: "rent", type: "home" }],
  ["2 bhk kiraya 10 hazar", { beds: "2", intent: "rent", maxPrice: R(10000) }],
  ["telibandha me dukan", { locality: "teli", type: "commercial_unit" }],
  ["naya raipur plot 15 lakh se kam", { locality: "nava", type: "plot", maxPrice: L(15) }],
  ["20 lakh se 30 lakh tak flat", { minPrice: L(20), maxPrice: L(30), type: "flat" }],
  ["50 lakh se zyada ka ghar", { minPrice: L(50), type: "home" }],
  ["1 karod ke andar", { maxPrice: C(1) }],
  ["do kamre ka flat", { beds: "2", type: "flat" }],
  ["teen bhk tatibandh", { beds: "3", locality: "tati" }],
  ["kheti ki zameen durg me", { type: "farmland", locality: "durg" }],
  ["malik se plot", { seller: "owner", type: "plot" }],
  ["bina broker ke flat", { seller: "owner", type: "flat" }],
  ["AIIMS ke paas kamra kiraye par", { ...AIIMS, intent: "rent" }],
  ["शंकर नगर 2 bhk under 40 lakh", { locality: "shankar,shankar2", beds: "2", maxPrice: L(40) }],
  ["flat मोवा में 30 लाख तक", { type: "flat", locality: "mowa", maxPrice: L(30) }],
  ["2 बीएचके in Telibandha", { beds: "2", locality: "teli" }],
  ["रायपुर flat rent 12k", { locality: "raipur", type: "flat", intent: "rent", maxPrice: R(12000) }],
  ["plot चाहिए नवा रायपुर me", { type: "plot", locality: "nava" }],
  ["2 bhk शंकरनगर ४० लाख", { beds: "2", locality: "shankar,shankar2", maxPrice: L(40) }],
  ["ghar chahiye samta colony mein", { type: "home", locality: "samta" }],
  ["kota me 3 kamre wala makan bikau", { locality: "kota", beds: "3", type: "home", intent: "sale" }],
  ["25 lakh ke under house", { maxPrice: L(25), type: "home" }],
  ["kam se kam 1200 sqft plot", { minArea: "1200", type: "plot" }],
  ["office किराए पर civil lines", { type: "commercial_unit", intent: "rent", locality: "civil" }],
  ["dedh crore ka bungalow", { maxPrice: C(1.5), type: "home" }],
  ["10 se 12 hazar kiraya", { minPrice: R(10000), maxPrice: R(12000), intent: "rent" }],
  ["flat 2 se 3 bhk mowa", { type: "flat", beds: "2,3", locality: "mowa" }],
  ["saste plot bhilai", { type: "plot", locality: "bhilai", words: "saste" }],
  ["tatibandh ya mowa me flat", { locality: "tati,mowa", type: "flat" }],
  ["40 lakh ka makan shankar nagar raipur", { maxPrice: L(40), type: "home", locality: "shankar" }],
  ["sunrise society me 2 bhk", { words: "sunrise society", beds: "2" }],
  ["तालाब के सामने मकान", { words: "तालाब सामने", type: "home" }],
  ["मंदिर के पीछे प्लॉट", { words: "मंदिर पीछे", type: "plot" }],
  ["balaji builders flat", { words: "balaji builders", type: "flat" }],
  ["hanuman mandir ke paas", { words: "hanuman mandir" }],
  ["ashoka ratan", { words: "ashoka ratan" }],
  ["अशोका रतन में 3 बीएचके", { words: "अशोका रतन", beds: "3" }],
  ["sai vatika duplex", { words: "sai vatika duplex" }],
  ["garden wala ghar", { words: "garden", type: "home" }],
  ["पार्किंग वाला फ्लैट", { words: "पार्किंग", type: "flat" }],
  ["lift वाली building", { words: "lift", type: "building" }],
  ["east facing plot", { words: "east facing", type: "plot" }],
  ["पूर्व मुखी प्लॉट", { words: "पूर्व मुखी", type: "plot" }],
  // Written the other ways people write
  ["टाटीबंध में २ कमरे का फ्लैट २० लाख तक", { locality: "tati", beds: "2", type: "flat", maxPrice: L(20) }],
  ["फ़्लैट बिकाऊ है मोवा में", { type: "flat", intent: "sale", locality: "mowa" }],
  ["कोटा में किराये का मकान 7000 रुपये", { locality: "kota", intent: "rent", type: "home", maxPrice: R(7000) }],
  ["भिलाई में दुकान बिक्री", { locality: "bhilai", type: "commercial_unit", intent: "sale" }],
  ["दुर्ग शहर में 30 लाख से ऊपर का मकान", { locality: "durg", minPrice: L(30), type: "home" }],
  ["तेलीबांधा में 2 या 3 बीएचके", { locality: "teli", beds: "2,3" }],
  ["एम्स के नज़दीक प्लॉट", { ...AIIMS, type: "plot" }],
  ["सिविल लाइन्स में 2 करोड़ तक का बंगला", { locality: "civil", maxPrice: C(2), type: "home" }],
  ["शंकर नगर में फ्लैट या मकान", { locality: "shankar,shankar2", type: "flat,home" }],
  ["mowa me 25 se 35 lakh ke beech ghar", { locality: "mowa", minPrice: L(25), maxPrice: L(35), type: "home" }],
  ["telibandha 2bhk kiraye pe chahiye", { locality: "teli", beds: "2", intent: "rent" }],
  ["kharidna hai plot naya raipur me", { intent: "sale", type: "plot", locality: "nava" }],
  ["dukan bhada civil lines", { type: "commercial_unit", intent: "rent", locality: "civil" }],
  ["40 लाख में 2 bhk in Mowa", { maxPrice: L(40), beds: "2", locality: "mowa" }],
  [
    "samta colony में office 15k महीना",
    { locality: "samta", type: "commercial_unit", maxPrice: R(15000), intent: "rent" },
  ],
  ["NIT के पास 1 bhk 6000 tak", { ...NIT, beds: "1", maxPrice: R(6000) }],
  ["vidhan sabha road par zameen 1 acre", { locality: "road", type: "plot", minArea: "43560" }],
  ["new rajendra nagar me 1.5 crore tak ka villa", { locality: "rajendra", maxPrice: C(1.5), type: "home" }],
  ["Atal Nagar flat 45 लाख के अंदर", { locality: "nava", type: "flat", maxPrice: L(45) }],
  ["बिल्डर से 3 bhk फ्लैट", { seller: "builder", beds: "3", type: "flat" }],
  ["ब्रोकर से मकान टाटीबंध", { seller: "broker", type: "home", locality: "tati" }],
];

test("there are 214 search texts", () => {
  expect(CASES).toHaveLength(214);
});

test("a joiner inside a Hindi word does not split it", async () => {
  expect(clean("शक्\u200dति नगर")).toBe("शक्ति नगर");
  expect((await understand("शक्\u200dति विहार", find)).filters).toEqual({ words: "शक्ति विहार" });
});

test("a range that goes down in every unit stays a number", async () => {
  for (const text of ["flat 5000 to 3 thousand", "plot 9000 to 2 thousand sqft"]) {
    expect(JSON.stringify(await understand(text, find))).not.toContain("Infinity");
  }
});

test.each(CASES)("understands %j", async (text, expected) => {
  expect((await understand(text, find)).filters).toEqual(expected);
});

test("a name belongs to the city of the person, and a city in the text goes before it", async () => {
  expect(await understand("shankar nagar", find, "raipur")).toEqual({
    filters: { locality: "shankar" },
    choices: [],
    nearMe: false,
  });
  expect((await understand("shankar nagar bhilai", find, "raipur")).filters).toEqual({ locality: "shankar2" });
  // Nothing about a place is the whole city with its surroundings.
  expect((await understand("2 bhk", find, "raipur")).filters).toEqual({ beds: "2", locality: "raipur", around: "1" });
  expect((await understand("2 bhk durg", find, "raipur")).filters).toEqual({ beds: "2", locality: "durg" });
});

test("a name that is only elsewhere is offered and not guessed", async () => {
  const { filters, choices } = await understand("shankar nagar 2 bhk", find, "durg");
  expect(choices).toEqual([{ name: "shankar nagar", here: false, places: ["shankar", "shankar2"] }]);
  expect(filters).toEqual({ beds: "2", words: "shankar nagar", locality: "durg", around: "1" });
  expect((await understand("samta colony", find, "durg")).choices).toMatchObject([{ here: false, places: ["samta"] }]);
});

test.each(["2 bhk rent near me under 15000", "मेरे पास 2 बीएचके किराया 15000 तक", "2 bhk kiraya mere paas 15000 tak"])(
  "%s asks for the surroundings of the person",
  async (text) => {
    expect(await understand(text, find, "raipur")).toEqual({
      filters: { intent: "rent", beds: "2", maxPrice: R(15_000) },
      choices: [],
      nearMe: true,
    });
  },
);
