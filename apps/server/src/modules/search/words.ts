/**
 * Reads a search written in words, in English, Hindi or both, into the filters of the search. Whatever it does not
 * understand stays as `words`, which the search matches against the names of the properties.
 * The only look into the database is `findNamed`.
 */
import type { Db } from "../../db.ts";
import { plain, soundsOf } from "../../names.ts";
import { switches } from "../../settings.ts";
import { splitWords } from "./filters.ts";

export interface Named {
  id: string;
  kind: "city" | "locality" | "district" | "state" | "landmark";
  name: string;
  latitude: number;
  longitude: number;
  /** The places it lies in. */
  above: string[];
}
/** Places and landmarks that have one of these names, or for a place one of these sounds. */
export type Find = (names: string[], sounds: string[]) => Promise<Named[]>;

/** In the form the web address and saved searches have them. Prices are in paise. */
export type Understood = Partial<
  Record<
    | "intent"
    | "type"
    | "bedrooms"
    | "beds"
    | "minPrice"
    | "maxPrice"
    | "minArea"
    | "maxArea"
    | "seller"
    | "locality"
    | "near"
    | "within"
    | "around"
    | "forWhom"
    | "words",
    string
  >
>;

/** A name that says too little: it is only in other cities, or there are several of it. The person picks. */
export interface Choice {
  name: string;
  /** False: none of them lies in the city of the person. */
  here: boolean;
  places: string[];
}

export interface Said {
  filters: Understood;
  choices: Choice[];
  /** "Near me". The browser asks for the position, so the server never learns it from here. */
  nearMe: boolean;
  /** A name after "near" that none of our places has, and the words that stay when it is found elsewhere. */
  unknown?: { name: string; words: string };
}

/** Kilometres around a landmark. */
export const NEAR_KM = 3;
/** The longest name that is looked for, in words. */
const NAME_WORDS = 5;

/** One form for a word of the vocabulary, however its dots are written. */
const fold = (word: string) => word.replace(/\u093c/g, "").replace(/\u0901/g, "\u0902");
const set = (words: string) => new Set(words.split(" ").map((word) => fold(word.normalize("NFKC"))));
/** Phrases of several words are written with "_". */
const phrases = (words: string) =>
  words.split(" ").map((phrase) => phrase.split("_").map((word) => fold(word.normalize("NFKC"))));

const NUMBERS = new Map(
  Object.entries({
    1: "one ek एक",
    1.5: "dedh डेढ़",
    2: "two do दो",
    2.5: "dhai ढाई",
    3: "three teen tin तीन",
    4: "four char chaar चार",
    5: "five paanch panch पांच",
    6: "six chhe chah छह छः",
    7: "seven saat सात",
    8: "eight aath आठ",
    9: "nine nau नौ",
    10: "ten das दस",
    15: "pandrah पंद्रह",
    20: "twenty bees बीस",
    25: "pachees pachis पच्चीस",
    30: "thirty tees तीस",
    40: "forty chalis chaalis चालीस",
    50: "fifty pachas pachaas पचास",
    60: "sixty saath साठ",
    70: "seventy sattar सत्तर",
    80: "eighty assi अस्सी",
    90: "ninety nabbe नब्बे",
  }).flatMap(([value, words]) => [...set(words)].map((word): [string, number] => [word, Number(value)])),
);

const BEDS = phrases(
  "bhk b_h_k bedroom bedrooms bed_room bed_rooms bed beds room rooms kamre kamra kamron बीएचके बी_एच_के बेडरूम बेड_रूम कमरे कमरा कमरों",
);

const MONEY: [number, string[][]][] = [
  [1e7, phrases("crore crores cr karod करोड़ करोड")],
  [1e5, phrases("lakh lakhs lac lacs lack l लाख")],
  [1e3, phrases("k thousand thousands hazar hajar hazaar हज़ार हजार")],
];
const RUPEES = set("₹ rs inr rupee rupees rupaye rupay रुपये रुपए रुपया रु");

const AREA: [number, string[][]][] = [
  [1, phrases("sqft sq_ft sq_feet square_feet square_foot sft वर्ग_फुट वर्ग_फीट स्क्वायर_फीट स्क्वायर_फुट")],
  [10.7639, phrases("sqm sq_m sq_mt sq_meter sq_metre square_meter square_metre वर्ग_मीटर")],
  [9, phrases("sqyd sq_yd sq_yards square_yards gaj गज वर्ग_गज")],
  [43_560, phrases("acre acres एकड़ एकड")],
  [435.6, phrases("decimal dismil डिसमिल")],
  [107_639, phrases("hectare hectares हेक्टेयर")],
];

const MOST_BEFORE = phrases(
  "under below less_than upto up_to within max maximum not_more_than budget अधिकतम ज्यादा_से_ज्यादा zyada_se_zyada बजट",
);
const LEAST_BEFORE = phrases(
  "over above more_than min minimum from starting atleast at_least कम_से_कम kam_se_kam न्यूनतम",
);
const MOST_AFTER = phrases(
  "तक tak से_कम se_kam के_अंदर के_अन्दर के_भीतर के_नीचे से_नीचे के_under ke_andar ke_ander ke_under ke_niche max maximum or_less and_below में",
);
const LEAST_AFTER = phrases(
  "से_ज्यादा से_अधिक से_ऊपर के_ऊपर se_zyada se_jyada se_upar se_adhik ke_upar and_above or_more plus min minimum",
);
/** Words that say a number is a price, not how high or low. */
const PRICE_WORDS = set("price cost rent budget कीमत दाम किराया बजट kimat keemat kiraya of is है की का");
const BETWEEN_AFTER = phrases("के_बीच के_बिच ke_beech ke_bich ke_bech");

const RENT = phrases(
  "for_rent on_rent rent rental rentals lease per_month a_month every_month month monthly bhada bhade भाड़ा भाड़े kiraya kiraye kiraaye किराया किराए किराये किराय प्रति_माह प्रति_महीना हर_महीने महीना महीने mahina mahine per_mahina har_mahine",
);
const NEAR_ME = phrases(
  "near_me near_by_me nearby_me around_me close_to_me next_to_me near_my_location mere_paas mere_pas mere_aas_paas mere_aaspaas mere_nazdik mere_karib मेरे_पास मेरे_आसपास मेरे_आस_पास मेरे_नज़दीक मेरे_नजदीक मेरे_करीब",
);
const SALE = phrases(
  "for_sale sale buy buying purchase resale kharid kharidna kharidne bikri bikau खरीद खरीदना खरीदनी खरीदने खरीदें खरीदनी_है बिक्री बिकाऊ",
);

const SELLERS: [string, string[][]][] = [
  ["owner", phrases("no_broker no_brokerage without_broker without_brokerage bina_broker bina_dalal bina_brokerage")],
  ["owner", phrases("बिना_ब्रोकर बिना_दलाल बिना_ब्रोकरेज from_owner by_owner direct_owner direct_from_owner")],
  ["owner", phrases("owner_se malik_se मालिक_से seedha_malik सीधे_मालिक_से owner owners मालिक malik")],
  ["builder", phrases("from_builder by_builder direct_builder builder_se बिल्डर_से")],
  ["broker", phrases("from_broker by_broker broker_se ब्रोकर_से broker brokers dealer ब्रोकर दलाल")],
];

const PG = phrases(
  "pg pgs paying_guest paying_guests co_living coliving hostel hostels पीजी पी_जी पेइंग_गेस्ट हॉस्टल होस्टल छात्रावास",
);
/** Who a house is for. A filter where it may be one, and otherwise words that ask for nothing. */
const FOR_WHOM: [string, string[][]][] = [
  [
    "women",
    phrases("for_girls for_women for_ladies girls girl ladies women womens ladkiyon लड़कियों गर्ल्स महिला महिलाओं लेडीज़"),
  ],
  ["men", phrases("for_boys for_men for_gents boys boy gents men mens ladkon लड़कों बॉयज़ पुरुष पुरुषों")],
];
const TYPES: [string, string[][]][] = [
  ["pg", PG],
  ["flat", phrases("flat flats apartment apartments फ्लैट फ़्लैट अपार्टमेंट")],
  [
    "home",
    phrases("house houses home homes villa villas bungalow bunglow makan makaan ghar kothi मकान घर कोठी बंगला विला"),
  ],
  ["plot", phrases("plot plots प्लॉट प्लाट भूखंड")],
  [
    "farmland",
    phrases("farmland farm_land farm_house_land agricultural_land agriculture_land agricultural krishi_bhumi"),
  ],
  ["farmland", phrases("kheti_ki_zameen kheti_ki_jameen kheti_ki_zamin kheti khet खेती_की_ज़मीन कृषि_भूमि खेती खेत कृषि")],
  [
    "commercial_unit",
    phrases("shop shops office offices showroom commercial dukan dukaan दुकान दफ्तर दफ़्तर ऑफिस ऑफ़िस आफिस शोरूम"),
  ],
  ["building", phrases("whole_building building इमारत बिल्डिंग पूरी_इमारत")],
  ["project", phrases("project projects प्रोजेक्ट परियोजना")],
];
/** Land without a word for farming is a plot. */
const LAND = set("land zameen jameen zamin jamin ज़मीन जमीन भूमि");

/** Words that ask for nothing, so they are neither a filter nor part of a name. */
const NOISE = set(
  [
    "in at the a an for of with and or to near nearby close by want wanted need needed looking look search find show",
    "me i my we is are any some all property properties please pls plz best cheap good nice new sasta achha accha",
    "area locality city price cost budget rs chahiye chaiye chahie mein main mai ka ki ke ko par pe se aur ya ek hai",
    "room rooms kamra kamre bhk कमरा कमरे बीएचके",
    "hain mujhe hume humko paas pass nazdik dikhao dikhaye batao wala wali vala",
    "में मे का की के को पर से और या एक है हैं चाहिए चाहिये मुझे हमें पास नज़दीक नजदीक करीब दिखाओ दिखाएं बताओ वाला वाली",
    "सस्ता अच्छा नया इलाका इलाके शहर कीमत दाम लिए लिये तथा अंदर भीतर बीच between रुपये रु ₹",
  ].join(" "),
);

const NEAR = set("near nearby beside opposite");
const CLOSE_BY = set("paas pass nazdik पास नज़दीक नजदीक करीब");
const ENDS_NAME = set("in at for with and or ke ka ki me mein के का की में और");

interface Token {
  text: string;
  key: string;
  used: boolean;
}

function tokens(input: string): Token[] {
  const text = plain(input)
    .toLowerCase()
    .replace(/(\d),(?=\d)/g, "$1")
    // 20-30 lakh and 20 lakh - 30 lakh are a range.
    .replace(/(?<=\d[\p{L}\p{M}\s]{0,8})[-–—](?=\s*₹?\s*\d)/gu, " to ")
    .replace(/(?<=[\p{L}\p{M}\d])\s*\+/gu, " plus ")
    .replace(/₹/g, " ₹ ")
    .replace(/(\d)(?!(?:st|nd|rd|th)\b)(?=\p{L})/gu, "$1 ")
    .replace(/(\p{L}|\p{M})(?=\d)/gu, "$1 ");
  return text
    .split(/[^\p{L}\p{M}\p{N}.₹]+|\.(?!\d)|(?<!\d)\./u)
    .filter(Boolean)
    .map((word) => ({ text: word, key: fold(word), used: false }));
}

/** How many tokens from `at` one of these phrases takes, or 0. The longest wins. */
function match(all: Token[], at: number, list: string[][]): number {
  let longest = 0;
  for (const phrase of list) {
    if (phrase.length > longest && phrase.every((word, i) => all[at + i]?.key === word && !all[at + i]!.used)) {
      longest = phrase.length;
    }
  }
  return longest;
}
/** The same for a phrase that ends just before `end`. */
function matchBefore(all: Token[], end: number, list: string[][]): number {
  const found = list.filter((p) =>
    p.every((word, i) => all[end - p.length + i]?.key === word && !all[end - p.length + i]!.used),
  );
  return Math.max(0, ...found.map((phrase) => phrase.length));
}
function unit(all: Token[], at: number, units: [number, string[][]][]) {
  for (const [times, list] of units) {
    const length = match(all, at, list);
    if (length) return { times, length };
  }
  return null;
}
const use = (all: Token[], from: number, to: number) => {
  for (let i = from; i < to; i++) all[i]!.used = true;
};

/** A number written in digits or as a word. Words count only before a unit, because "do" is also English. */
function numberAt(all: Token[], at: number): { value: number; word: boolean; length: number } | null {
  const token = all[at];
  if (!token || token.used) return null;
  if (/^\d+(\.\d+)?$/.test(token.key)) return { value: Number(token.key), word: false, length: 1 };
  if (token.key === fold("साढे") || token.key === "sadhe") {
    const next = numberAt(all, at + 1);
    return next && { value: next.value + 0.5, word: true, length: next.length + 1 };
  }
  const value = NUMBERS.get(token.key);
  return value === undefined ? null : { value, word: true, length: 1 };
}

const AT_LEAST = phrases("atleast at_least min minimum कम_से_कम kam_se_kam");
const OR_MORE = phrases("plus or_more and_above से_ज्यादा से_अधिक se_zyada se_jyada");
/** The highest choice of the filter "exact bedrooms", which means so many or more. */
const MOST_BEDS = 5;

/** "2 bhk" asks for exactly two. Only "2+", "at least 2" and the like ask for two or more. */
function bedrooms(all: Token[], found: Understood) {
  const exact = new Set<number>();
  let least: number | undefined;
  const count = (value: number) => Number.isInteger(value) && value >= 1 && value <= 50;
  const take = (values: number[], atLeast: boolean) => {
    for (const value of values.filter(count)) {
      if (atLeast) least = Math.min(value, least ?? value);
      else exact.add(Math.min(value, MOST_BEDS));
    }
  };
  for (let at = 0; at < all.length; at++) {
    const first = numberAt(all, at);
    if (!first) continue;
    let end = at + first.length;
    const values = [first.value];
    let more = match(all, end, OR_MORE);
    end += more;
    // "2 or 3 bhk"
    if (!more && match(all, end, phrases("or to and या और se से"))) {
      const second = numberAt(all, end + 1);
      if (second && match(all, end + 1 + second.length, BEDS)) {
        // "2 to 4" means the ones between too.
        const range = !match(all, end, phrases("or and या और"));
        for (let value = first.value + 1; range && value < Math.min(second.value, MOST_BEDS); value++)
          values.push(value);
        values.push(second.value);
        end += 1 + second.length;
      }
    }
    const length = match(all, end, BEDS);
    if (!length && match(all, end, [["rk"]])) {
      use(all, at, end + 1);
      continue;
    }
    if (!length) continue;
    const before = matchBefore(all, at, AT_LEAST);
    const after = match(all, end + length, OR_MORE);
    more ||= before || after;
    take(values, more > 0);
    use(all, at - before, end + length + after);
  }
  // "bhk 2"
  for (let at = 0; at < all.length; at++) {
    const length = match(all, at, BEDS);
    const number = length ? numberAt(all, at + length) : null;
    if (!number || number.word) continue;
    const end = at + length + number.length;
    const before = matchBefore(all, at, AT_LEAST);
    const after = match(all, end, OR_MORE);
    take([number.value], before + after > 0);
    use(all, at - before, end + after);
  }
  if (least !== undefined) found.bedrooms = String(least);
  else if (exact.size) found.beds = [...exact].sort((a, b) => a - b).join(",");
}

interface Amount {
  from: number;
  to: number;
  value: number;
  times: number | null;
  currency: boolean;
  word: boolean;
}

/** A number with its unit, such as "1 crore 20 lakh" or "rs 15000". */
function amountAt(all: Token[], at: number, units: [number, string[][]][], money: boolean): Amount | null {
  let from = at;
  let currency = false;
  if (money && all[from] && !all[from]!.used && RUPEES.has(all[from]!.key)) {
    currency = true;
    from++;
  }
  const number = numberAt(all, from);
  if (!number) return null;
  let to = from + number.length;
  const first = unit(all, to, units);
  let value = number.value * (first?.times ?? 1);
  if (first) {
    to += first.length;
    // A smaller unit may follow a larger one.
    const next = money ? numberAt(all, to) : null;
    const second = next && unit(all, to + next.length, units);
    if (next && second && second.times < first.times) {
      value += next.value * second.times;
      to += next.length + second.length;
    }
  }
  if (money && all[to] && !all[to]!.used && RUPEES.has(all[to]!.key)) {
    currency = true;
    to++;
  }
  return { from: at, to, value, times: first?.times ?? null, currency, word: number.word };
}

/**
 * The first number of a range in the unit of the second. "80 to 1 crore" means 80 lakh, so where that unit makes it
 * the larger one, a smaller unit is taken if it brings the two closer together. "50 to 40 lakh" stays as it is.
 */
function borrowed(value: number, second: Amount, units: [number, string[][]][]): number {
  const same = value * second.times!;
  if (same <= second.value) return same;
  const smaller = units.map(([times]) => value * times).filter((amount) => amount <= second.value);
  if (!smaller.length) return same;
  const closest = Math.max(...smaller);
  return second.value / closest < same / second.value ? closest : same;
}

/** Sets the least and most of a price or an area from amounts, ranges and words like "under". */
function limits(all: Token[], units: [number, string[][]][], money: boolean) {
  let least: number | undefined;
  let most: number | undefined;
  for (let at = 0; at < all.length; at++) {
    const first = amountAt(all, at, units, money);
    if (!first) continue;
    let end = first.to;
    let second: Amount | null = null;
    const between = matchBefore(all, at, [["between"]]);
    const joint = match(all, end, phrases("to se से and और तथा या"));
    if (joint) {
      const other = amountAt(all, end + joint, units, money);
      const word = all[end]!.key;
      const needsBetween = word === "and" || word === fold("और") || word === "तथा" || word === "या";
      if (other && (!needsBetween || between || match(all, other.to, BETWEEN_AFTER))) {
        second = other;
        end = other.to;
      }
    }
    const times = second?.times ?? first.times;
    // The first of a range takes the unit of the second: "20 to 30 lakh".
    const low = first.times === null && second?.times ? borrowed(first.value, second, units) : first.value;
    const high = second ? second.value * (second.times === null ? (first.times ?? 1) : 1) : undefined;

    let start = at;
    let atLeast = false;
    let atMost = false;
    let priced = false;
    for (;;) {
      const under = matchBefore(all, start, MOST_BEFORE);
      const over = under ? 0 : matchBefore(all, start, LEAST_BEFORE);
      const about = !under && !over && PRICE_WORDS.has(all[start - 1]?.key ?? "") && !all[start - 1]!.used ? 1 : 0;
      if (!under && !over && !about) break;
      atMost ||= under > 0;
      atLeast ||= over > 0;
      priced = true;
      start -= under || over || about;
    }
    if (second) end += match(all, end, BETWEEN_AFTER);
    const over = match(all, end, LEAST_AFTER);
    const under = over ? 0 : match(all, end, MOST_AFTER);
    // "में" closes a price only, as in "40 लाख में". Elsewhere it is the "in" of a place.
    const weak = under === 1 && all[end]?.key === "में";
    if (!second) {
      atLeast ||= over > 0;
      atMost ||= under > 0 && !weak;
    }
    const rentAfter = money && match(all, end + under + over, RENT) > 0;

    const value = high ?? low;
    const stated = times !== null || first.currency || (second?.currency ?? false);
    const meant = money
      ? stated || (!first.word && value >= 1000 && (priced || atLeast || atMost || rentAfter || second !== null))
      : times !== null;
    if (!meant) continue;
    use(all, Math.min(start, between ? at - between : start), end + over + under);
    if (second) {
      least = Math.min(low, high!);
      most = Math.max(low, high!);
    } else if (atLeast && !atMost) least = low;
    else if (atMost || money) most = low;
    else least = low;
    at = end + over + under - 1;
  }
  return { least, most };
}

/** Takes every phrase of a list out of the text. */
function takeAll(all: Token[], list: string[][]): boolean {
  let found = false;
  for (let at = 0; at < all.length; at++) {
    const length = match(all, at, list);
    if (!length) continue;
    use(all, at, at + length);
    found = true;
  }
  return found;
}

const RANK = { city: 0, locality: 1, district: 2, state: 3, landmark: 4 };

/** Finds the names of places in what is left: longer names first, and exact names before those that only sound so. */
async function places(all: Token[], found: Understood, find: Find, city: string | undefined): Promise<Choice[]> {
  const spans: { from: number; to: number; name: string }[] = [];
  for (let length = NAME_WORDS; length >= 1; length--) {
    for (let from = 0; from + length <= all.length; from++) {
      const part = all.slice(from, from + length);
      if (part.some((token) => token.used)) continue;
      // A name may hold "new" or "city", but does not begin or end with a word like "in".
      if (
        length === 1
          ? NOISE.has(part[0]!.key) || /^[\d.]+$/.test(part[0]!.key)
          : [part[0]!, part.at(-1)!].some((t) =>
              ["in", "me", "at", "में", "के", "का", "की", "पास", "near"].includes(t.key),
            )
      ) {
        continue;
      }
      spans.push({ from, to: from + length, name: part.map((token) => token.text).join(" ") });
    }
  }
  if (!spans.length) return [];
  const sounds = spans.flatMap((span) => soundsOf(span.name)).filter((sound) => sound.length > 2);
  const named = await find(
    spans.map((span) => span.name),
    sounds,
  );
  const chosen: Named[][] = [];
  const spoken = new Map<Named[], string>();
  for (const exact of [true, false]) {
    for (const span of spans) {
      if (all.slice(span.from, span.to).some((token) => token.used)) continue;
      const heard = soundsOf(span.name).filter((sound) => sound.length > 2);
      const hits = named.filter((place) =>
        exact
          ? clean(place.name) === span.name
          : place.kind !== "landmark" && soundsOf(place.name).some((sound) => heard.includes(sound)),
      );
      if (!hits.length) continue;
      const best = Math.min(...hits.map((place) => RANK[place.kind]));
      const same = new Map(hits.filter((place) => RANK[place.kind] === best).map((place) => [place.id, place]));
      const group = [...same.values()];
      spoken.set(group, span.name);
      chosen.push(group);
      use(all, span.from, span.to);
    }
  }
  const landmark = chosen.flat().find((place) => place.kind === "landmark");
  if (landmark) {
    found.near = `${landmark.longitude},${landmark.latitude}`;
    found.within = String(NEAR_KM);
  }
  const groups = chosen.filter((group) => group[0]!.kind !== "landmark");
  const ids = new Set(groups.flat().map((place) => place.id));
  // Of places with one name, those inside another place that was named: "Shankar Nagar Bhilai".
  const choices: Choice[] = [];
  const narrowed = groups.flatMap((group) => {
    const inside = group.filter((place) => place.above.some((id) => ids.has(id)));
    // Without a word about where, a name belongs to the city of the person. A city or a district is a word about where.
    const small = group[0]!.kind === "locality";
    const here = city && small && !inside.length ? group.filter((p) => p.id === city || p.above.includes(city)) : [];
    const meant = inside.length ? inside : here;
    const name = spoken.get(group)!;
    if (meant.length === 1 || !small) return meant.length ? meant : group;
    if (meant.length > 1 || group.length > 1 || city) {
      const some = (meant.length ? meant : group).slice(0, 5);
      choices.push({ name, here: meant.length > 0, places: some.map((place) => place.id) });
    }
    if (meant.length || !city) return meant.length ? meant : group;
    // Only elsewhere: it is offered, never guessed, and looked for among the addresses of this city.
    found.words = [found.words, name].filter(Boolean).join(" ");
    return [];
  });
  // The filter lists any of the places, so a city around a named locality would widen it.
  const around = new Set(narrowed.flatMap((place) => place.above));
  const wanted = [...new Set(narrowed.map((place) => place.id))].filter((id) => !around.has(id));
  if (wanted.length) found.locality = wanted.slice(0, 5).join(",");
  return choices;
}

/** The tokens after "near", or before "के पास", up to the next word that was understood. */
function besideNear(all: Token[]): Token[] {
  const at = all.findIndex((token) => NEAR.has(token.key) || CLOSE_BY.has(token.key));
  if (at < 0) return [];
  const step = NEAR.has(all[at]!.key) ? 1 : -1;
  const name: Token[] = [];
  for (let i = at + step; all[i] && name.length < NAME_WORDS; i += step) {
    const token = all[i]!;
    if (token.used || ENDS_NAME.has(token.key)) {
      // The "के" of "के पास".
      if (step < 0 && !name.length && !token.used) continue;
      break;
    }
    name.push(token);
  }
  return step < 0 ? name.reverse() : name;
}

/** `city` is the one the person looks in. A city in the text goes before it. */
export async function understand(text: string, find: Find, city?: string): Promise<Said> {
  const all = tokens(text);
  const found: Understood = {};

  const nearMe = takeAll(all, NEAR_ME);
  bedrooms(all, found);
  const area = limits(all, AREA, false);
  if (area.least) found.minArea = String(Math.round(area.least));
  if (area.most) found.maxArea = String(Math.round(area.most));
  // Seen before the price takes the word, as in "rent under 8000".
  const says = (list: string[][]) => all.some((_, at) => match(all, at, list) > 0);
  const [rent, sale] = [says(RENT), says(SALE)];
  const price = limits(all, MONEY, true);
  const paise = (rupees: number | undefined) => {
    const value = Math.round((rupees ?? 0) * 100);
    return value > 0 && Number.isSafeInteger(value) ? String(value) : undefined;
  };
  if (paise(price.least)) found.minPrice = paise(price.least)!;
  if (paise(price.most)) found.maxPrice = paise(price.most)!;

  const house = says(PG);
  if (house) {
    for (const [whom, list] of FOR_WHOM) if (takeAll(all, list) && switches.pgForWhom) found.forWhom ??= whom;
  }
  for (const [seller, list] of SELLERS) {
    if (takeAll(all, list)) found.seller ??= seller;
  }
  takeAll(all, RENT);
  takeAll(all, SALE);
  if (rent) found.intent = "rent";
  else if (sale) found.intent = "sale";

  const types = TYPES.filter(([, list]) => takeAll(all, list)).map(([type]) => type);
  const land = takeAll(
    all,
    [...LAND].map((word) => [word]),
  );
  if (land && !types.includes("farmland")) types.push("plot");
  if (types.length) found.type = [...new Set(types)].join(",");
  // A bed is only ever to let.
  if (types.join() === "pg") found.intent = "rent";

  const choices = await places(all, found, find, city);

  const rest = all.filter((token) => !token.used && !NOISE.has(token.key)).map((token) => token.text);
  const beside = found.near || nearMe ? [] : besideNear(all);
  const unknown = beside.some((token) => !NOISE.has(token.key)) && {
    name: beside.map((token) => token.text).join(" "),
    words: [found.words, ...all.filter((t) => !t.used && !NOISE.has(t.key) && !beside.includes(t)).map((t) => t.text)]
      .filter(Boolean)
      .join(" ")
      .slice(0, 200)
      .trim(),
  };
  if (rest.length) found.words = [found.words, ...rest].filter(Boolean).join(" ").slice(0, 200).trim();
  if (city && !found.locality && !found.near && !nearMe) {
    found.locality = city;
    found.around = "1";
  }
  return { filters: found, choices, nearMe, ...(unknown && { unknown }) };
}

/** A name of the database as the words of a search give it. */
export const clean = (name: string) => splitWords(name).join(" ");

/** How long the names of places are kept before they are read again. */
const KEPT_FOR = 10 * 60_000;

interface Names {
  until: number;
  /** As `clean` gives them. */
  spelled: Map<string, Named[]>;
  /** Places only. A landmark is found by its spelling. */
  sounding: Map<string, Named[]>;
}
let kept = new WeakMap<Db, Promise<Names>>();

/** After an import. Another process sees it within ten minutes. */
export const forgetNames = () => {
  kept = new WeakMap();
};

async function readNames(db: Db): Promise<Names> {
  const places = await db
    .selectFrom("locality")
    .where("mergedInto", "is", null)
    .select(["id", "parentId", "kind", "nameEn", "nameHi", "aliases", "latitude", "longitude"])
    .execute();
  const landmarks = await db.selectFrom("place").select(["id", "nameEn", "nameHi", "latitude", "longitude"]).execute();
  const names: Names = { until: Date.now() + KEPT_FOR, spelled: new Map(), sounding: new Map() };
  const add = (map: Map<string, Named[]>, key: string, named: Named) => {
    const list = map.get(key);
    if (list) list.push(named);
    else map.set(key, [named]);
  };

  const parents = new Map(places.map((place) => [place.id, place.parentId]));
  for (const { parentId, nameEn, nameHi, aliases, ...place } of places) {
    const above: string[] = [];
    for (let id = parentId; id && !above.includes(id); id = parents.get(id) ?? null) above.push(id);
    for (const name of [nameEn, nameHi, ...aliases]) {
      if (!name) continue;
      const named = { ...place, name, above } as Named;
      add(names.spelled, clean(name), named);
      for (const sound of soundsOf(name)) add(names.sounding, sound, named);
    }
  }
  for (const { nameEn, nameHi, ...place } of landmarks) {
    for (const full of [nameEn, nameHi]) {
      if (!full) continue;
      const short = [full, full.split(",")[0]!, full.replace(/ (Raipur|रायपुर)$/, "")];
      for (const name of new Set(short)) {
        add(names.spelled, clean(name), { ...place, kind: "landmark", name, above: [] });
      }
    }
  }
  return names;
}

export const findNamed =
  (db: Db): Find =>
  async (names, sounds) => {
    let read = kept.get(db);
    if (!read || (await read).until < Date.now()) {
      read = readNames(db);
      // A failed reading is not kept.
      read.catch(() => kept.delete(db));
      kept.set(db, read);
    }
    const { spelled, sounding } = await read;
    return [
      ...new Set([
        ...names.flatMap((name) => spelled.get(name) ?? []),
        ...sounds.flatMap((sound) => sounding.get(sound) ?? []),
      ]),
    ];
  };
