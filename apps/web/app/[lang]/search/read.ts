import { ApiError } from "@/lib/api";
import { numberOrText } from "@/lib/calculators";
import { COPY } from "@/lib/copy";
import { type FieldProblem, fieldText } from "@/lib/field-text";
import { parseMoney } from "@/lib/format";
import { placeName as nameOf } from "@/lib/paths";
import { type Get, missing, none } from "@/lib/server-api";
import { type Language, SITE_CENTER } from "@/lib/site";
import { factValue, pick, ROLES, roleName, TYPES, typeName } from "@/lib/text";
import type { Locality, SearchReply } from "@/lib/types";

/** Only the two searches without a filter are offered to search engines. */
export function about(raw: Raw, lang: Language) {
  const set = Object.entries(raw).filter(([, value]) => value && value !== "any");
  const intent = set.length === 1 && set[0]![0] === "intent" ? set[0]![1] : undefined;
  const plain = !set.length || intent === "buy" || intent === "sale" || intent === "rent";
  return {
    lang,
    path: plain ? (intent === "rent" ? "/search?intent=rent" : "/search") : undefined,
    title: COPY[lang].searchPage.title,
    index: plain,
  };
}

/** What the address may hold besides the intent, the typed place and the page. */
const HELD = [
  "type",
  "locality",
  "around",
  "minPrice",
  "maxPrice",
  "minArea",
  "maxArea",
  "bedrooms",
  "seller",
  "beds",
  "bathrooms",
  "furnishing",
  "floor",
  "age",
  "parking",
  "facing",
  "stage",
  "since",
  "seen",
  "noBrokerage",
  "sharing",
  "meals",
  "forWhom",
  "words",
  "box",
  "shape",
  "near",
  "within",
  "sort",
  "view",
  "at",
  "saved",
  "from",
  "fromWords",
] as const;
/** Several ticks of one group arrive as several values. */
const MANY = ["beds", "furnishing", "floor", "facing", "sharing", "forWhom"];
/** The further filters that mean something for a PG, and those that only a PG has. */
const PG_FILTERS = ["sharing", "meals", "forWhom", "furnishing", "since", "seen"];
const ONLY_PG = ["sharing", "meals", "forWhom"];
/** These say how the page looks or which saved search it came from. The search itself does not know them. */
/** `from` and `fromWords`: the search by name that a search by distance came from. */
const PAGE_ONLY = ["view", "at", "saved", "from", "fromWords", "city"];
type Query = Record<string, string>;
type Faults = Record<string, string>;
export type Raw = Record<string, string | string[] | undefined>;

/** "Civil Lines in Bilaspur", as the line that offers the other places writes it. */
export function inTown(place: Locality, lang: Language) {
  const hindi = lang === "hi";
  const name = (hindi && place.nameHi) || place.nameEn;
  const town = (hindi && (place.cityHi || place.districtHi)) || place.cityEn || place.district;
  const near = (hindi && place.nearHi) || place.nearEn;
  if (near) return pick(lang)(`${name} near ${near}`, `${near} के पास ${name}`);
  return pick(lang)(`${name} in ${town}`, `${town} में ${name}`);
}

export interface City {
  id: string;
  nameEn: string;
  nameHi: string | null;
}
const cityOf = (place: Locality | undefined): City | null => {
  if (place?.kind === "city") return place;
  return place?.cityId ? { id: place.cityId, nameEn: place.cityEn!, nameHi: place.cityHi ?? null } : null;
};
const isNamed = (place: { nameEn: string; nameHi: string | null }, name: string) =>
  [place.nameEn, place.nameHi].some((one) => one?.toLowerCase() === name.toLowerCase());

/** `chosen` is what the address says, as typed. `asked` is what the search is asked. */
async function read(raw: Raw, lang: Language, get: Get, kept: string | undefined) {
  const t = pick(lang);
  const one = (key: string) => {
    const value = raw[key];
    return (typeof value === "string" ? value : value?.[0])?.trim() ?? "";
  };
  const faults: Faults = {};
  const intent = one("intent");
  if (intent && !["buy", "sale", "rent"].includes(intent)) {
    faults.intent = fieldText(lang, { code: "wrong_choice" });
  }
  const chosen: Query = { intent: intent === "rent" ? "rent" : "sale" };
  for (const key of HELD) if (one(key)) chosen[key] = one(key).slice(0, 4000);
  for (const key of MANY) if (Array.isArray(raw[key])) chosen[key] = [...new Set(raw[key])].join(",").slice(0, 200);
  if (chosen.type === "any") delete chosen.type;
  // A bed is only ever to let.
  if (chosen.type === "pg") {
    chosen.intent = "rent";
    delete chosen.bedrooms;
  } else for (const key of ONLY_PG) delete chosen[key];

  const typed = one("place").slice(0, 200);
  const ids = chosen.locality?.split(",").slice(0, 5) ?? [];
  const had = (
    await Promise.all(ids.map((id) => get<Locality>(`/localities/${encodeURIComponent(id)}`).catch(missing)))
  ).filter((found) => found !== null);
  const joined = (by: Language) => had.map((place) => nameOf(by, place)).join(", ");
  const named = [joined("en"), joined("hi")].some((name) => name && name.toLowerCase() === typed.toLowerCase());
  let places: Locality[] = had;
  /** Other places of the same name. */
  let others: Locality[] = [];
  /** The name is not in the chosen city, only in others. */
  let elsewhere = false;

  // The city comes from the field, or else from the chosen place, or else from the last visit.
  const cities = (await get<{ items: City[] }>("/cities").catch(none))?.items ?? [];
  const cityTyped = one("city").slice(0, 80);
  const everywhere = cityTyped === "any" || (raw.city !== undefined && !cityTyped);
  const cityGiven = everywhere ? undefined : cities.find((city) => city.id === cityTyped || isNamed(city, cityTyped));
  if (cityTyped && !everywhere && !cityGiven) {
    faults.city = t("Choose a city from the list", "सूची से शहर चुनें");
  }
  const cityHad = cityOf(had[0]);
  // A search around a point or on the map has no place. There the form also says which city it showed.
  const changed = raw.cityWas !== undefined && one("cityWas") !== cityGiven?.id;
  const moved = Boolean(had.length ? everywhere || (cityGiven && cityHad?.id !== cityGiven.id) : cityGiven && changed);
  if (moved) {
    places = [];
    for (const key of ["locality", "around", "near", "within", "box", "shape", "at", "from", "fromWords"])
      delete chosen[key];
  }
  const cityKept = cities.find((city) => city.id === kept);
  let city: City | null = everywhere ? null : (cityGiven ?? cityHad ?? cityKept ?? null);
  if (everywhere) chosen.city = "any";
  const inCity = (item: Locality) => !city || item.kind !== "locality" || !item.cityId || item.cityId === city.id;
  const find = async (name: string) => {
    const query = new URLSearchParams({ q: name.slice(0, 80), ...(city && { city: city.id }) });
    return (await get<{ items: Locality[] }>(`/localities?${query}`).catch(missing))?.items ?? [];
  };

  if (typed && !named) {
    // "Civil Lines, Bilaspur" names the district too.
    const [name = "", district = ""] = typed.split(",").map((part) => part.trim().toLowerCase());
    const items = await find(name.length > 1 ? name : typed);
    const meant = items.find((item) =>
      [item.district, item.districtHi, item.cityEn, item.cityHi].some((d) => d && d.toLowerCase() === district),
    );
    const best = meant ?? items[0];
    elsewhere = Boolean(best && !meant && !inCity(best));
    places = best && !elsewhere ? [best] : [];
    others = items.filter(
      (item) => (elsewhere || item !== best) && item.nameEn.toLowerCase() === best?.nameEn.toLowerCase(),
    );
    delete chosen.around;
    if (places[0]) {
      chosen.locality = places[0].id;
      city = cityOf(places[0]) ?? city;
      // Another place ends a search by distance, as it does in a search in words.
      for (const key of ["near", "within", "from", "fromWords"]) delete chosen[key];
    } else delete chosen.locality;
  } else if (!typed && raw.place !== undefined && had.length) {
    // The field held the name of the place and was emptied.
    delete chosen.locality;
    places = [];
  }
  // A name out of a search in words that this city has several times, or not at all.
  const several = one("named").slice(0, 80);
  if (several && !typed) {
    const items = (await find(several)).filter((item) => isNamed(item, several));
    const here = items.filter((item) => item.cityId && item.cityId === city?.id);
    others = here.length ? here : items;
    elsewhere = !here.length && Boolean(city);
  }
  // Without a place it is the whole city with what people count to it.
  const unknown = typed !== "" && !named && !places.length;
  if (city && !chosen.locality && !unknown && !["near", "box", "shape"].some((key) => chosen[key])) {
    const whole = await get<Locality>(`/localities/${city.id}`).catch(none);
    if (whole) {
      places = [whole];
      chosen.locality = whole.id;
      if (whole.around?.length && one("around") !== "0") chosen.around = "1";
    }
  }
  if (!city || chosen.locality !== city.id) delete chosen.around;

  const asked: Query = { ...chosen };
  if (asked.around !== "1") delete asked.around;
  for (const key of PAGE_ONLY) delete asked[key];
  for (const key of ["minPrice", "maxPrice"] as const) {
    if (!asked[key]) continue;
    const paise = parseMoney(asked[key]);
    if (paise === null) {
      faults[key] = t("Write an amount, like 20 lakh or 25,000", "राशि लिखें, जैसे 20 लाख या 25,000");
      delete asked[key];
    } else asked[key] = String(paise);
  }
  for (const key of ["minArea", "maxArea"] as const) {
    if (asked[key]) asked[key] = String(numberOrText(asked[key]));
  }
  if (one("after") && one("after") !== "0") asked.after = one("after");
  const given = { cities, city, cityFromAddress: Boolean(cityGiven || cityHad || (typed && places.length)), elsewhere };
  return { chosen, asked, faults, typed: moved && named ? "" : typed, places, others, text: one, several, ...given };
}

/** Paise as a person writes an amount, which the address and the price fields hold. */
function written(paise: string, lang: Language) {
  const t = pick(lang);
  const rupees = Number(paise) / 100;
  if (rupees >= 1e7 && rupees % 1e5 === 0) return `${rupees / 1e7} ${t("crore", "करोड़")}`;
  if (rupees >= 1e5 && rupees % 1e3 === 0) return `${rupees / 1e5} ${t("lakh", "लाख")}`;
  return String(rupees);
}

/** The filters that a search written in words stands for, as changes to the address. */
async function fromWords(said: string, lang: Language, get: Get, city: City | null): Promise<Query> {
  const query = new URLSearchParams({ q: said, ...(city && { city: city.id }) });
  const found = await get<{ filters: Query; choices: { name: string }[]; nearMe: boolean }>(
    `/search/words?${query}`,
  ).catch(missing);
  // Without an answer all of it is looked for among the names.
  if (!found) return { words: said };
  const { minPrice, maxPrice, ...rest } = found.filters;
  return {
    words: "",
    around: "",
    // Another place, or none, ends a search by distance.
    near: "",
    within: "",
    from: "",
    fromWords: "",
    ...((rest.locality || rest.near || found.nearMe) && { locality: "", city: "", box: "", shape: "" }),
    ...(found.choices[0] && { named: found.choices[0].name }),
    ...(found.nearMe && { nearme: "1" }),
    // What was said about bedrooms replaces what was chosen before.
    ...(rest.beds && { bedrooms: "" }),
    ...(rest.bedrooms && { beds: "" }),
    ...rest,
    ...(minPrice && { minPrice: written(minPrice, lang) }),
    ...(maxPrice && { maxPrice: written(maxPrice, lang) }),
  };
}

/** A value the server refuses is left out and named, and the search runs with the rest. */
async function ask(asked: Query, faults: Faults, lang: Language, get: Get) {
  const sent = { ...asked };
  for (let turn = 0; turn < 3; turn++) {
    try {
      const reply = await get<SearchReply>(`/search?${new URLSearchParams(sent)}`);
      return { reply, sent };
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        return { reply: undefined, sent, wait: Number(error.extra.retryAfter) || 60 };
      }
      if (!(error instanceof ApiError) || error.status !== 400) break;
      const problems = (error.extra.problems ?? {}) as Record<string, FieldProblem>;
      let left = false;
      for (const [field, problem] of Object.entries(problems)) {
        // A part of a list is named like "type.0".
        const name = field.split(".")[0]!;
        if (!(name in sent) && !faults[name]) continue;
        faults[name] = fieldText(lang, problem);
        delete sent[name];
        left = true;
      }
      if (!left) break;
    }
  }
  return { reply: undefined, sent };
}

/** What the page shows, or the address to go to instead. */
export async function searchOf(raw: Raw, lang: Language, get: Get, kept?: string) {
  const t = pick(lang);
  const { chosen, asked, faults, typed, places, others, text, ...given } = await read(raw, lang, get, kept);
  const { city } = given;
  const place = places[0];
  const unknownPlace = typed !== "" && !place;

  const address = (change: Query) => {
    const next = new URLSearchParams({ ...chosen, ...change });
    for (const [key, value] of Array.from(next)) if (!value) next.delete(key);
    return `/${lang}/search?${next}`;
  };
  // What was written in words becomes filters in the address, each of which can then be changed or removed.
  const said = text("q").slice(0, 200);
  if (said) {
    const change = await fromWords(said, lang, get, city);
    return address({ ...(unknownPlace && !change.locality && { place: typed }), ...change });
  }
  const answer = unknownPlace ? null : await ask(asked, faults, lang, get);
  const reply = answer === null ? null : answer.reply;
  const sent = answer?.sent ?? asked;
  const minutes = answer?.wait && Math.ceil(answer.wait / 60);
  const { after: page, ...filters } = sent;
  const after = Number(page) || 0;

  const rent = chosen.intent === "rent";
  const placeName = places.length ? places.map((one) => nameOf(lang, one)).join(", ") : typed;
  const points = reply?.items ?? [];
  // Where most of them are. Halfway between the outermost ones there may be nothing.
  const middle = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!;
  const center: [number, number] = points.length
    ? [middle(points.map((item) => item.longitude)), middle(points.map((item) => item.latitude))]
    : chosen.near
      ? (chosen.near.split(",").map(Number) as [number, number])
      : place
        ? [place.longitude, place.latitude]
        : SITE_CENTER;
  const types = (value: string) =>
    value
      .split(",")
      .map((type) => (Object.hasOwn(TYPES, type) ? typeName(lang, type) : type))
      .join(", ");
  const kind = sent.type && Object.hasOwn(TYPES, sent.type) ? typeName(lang, sent.type) : t("Property", "संपत्ति");
  const summary = t(
    `${kind} for ${rent ? "rent" : "sale"}${placeName && ` in ${placeName}`}`,
    `${placeName && `${placeName} में `}${rent ? "किराए" : "बिक्री"} के लिए ${kind}`,
  );
  const filterNames: Record<string, string> = {
    type: t("Property type", "प्रकार"),
    locality: t("Place", "जगह"),
    around: t("With surroundings", "आसपास के साथ"),
    minPrice: t("Lowest price", "न्यूनतम कीमत"),
    maxPrice: t("Highest price", "अधिकतम कीमत"),
    minArea: t("Smallest area", "न्यूनतम क्षेत्रफल"),
    maxArea: t("Largest area", "अधिकतम क्षेत्रफल"),
    bedrooms: t("Bedrooms", "बेडरूम"),
    seller: t("Seller", "विक्रेता"),
    beds: t("Exact bedrooms", "ठीक इतने बेडरूम"),
    bathrooms: t("Bathrooms", "बाथरूम"),
    furnishing: t("Furnishing", "फ़र्निशिंग"),
    floor: t("Floor", "मंज़िल"),
    age: t("Age of the building", "इमारत की उम्र"),
    parking: t("Parking", "पार्किंग"),
    facing: t("Facing", "दिशा"),
    stage: t("Ready or being built", "तैयार या बन रही"),
    since: t("Offered since", "कब से सूची में"),
    seen: t("Checks", "जाँच"),
    noBrokerage: t("Brokerage", "ब्रोकरेज"),
    sharing: t("People in a room", "एक कमरे में लोग"),
    meals: t("Meals", "खाना"),
    forWhom: t("For", "किसके लिए"),
    words: t("Words", "शब्द"),
    box: t("Map area", "नक्शे का हिस्सा"),
    shape: t("Drawn area", "बनाया हुआ हिस्सा"),
    near: t("Distance", "दूरी"),
  };
  /** Refused values that have no field of their own on this page. */
  const unfielded: Record<string, string> = {
    box: filterNames.box!,
    shape: filterNames.shape!,
    near: filterNames.near!,
    within: filterNames.near!,
    locality: filterNames.locality!,
    after: t("Page number", "पेज संख्या"),
    ...Object.fromEntries(
      MANY.concat("bathrooms", "age", "parking", "stage", "since", "seen", "noBrokerage", "meals").map((key) => [
        key,
        filterNames[key]!,
      ]),
    ),
  };

  const sorts: [string, string][] = [
    ["best", t("Best checked first", "सबसे अच्छी जाँच पहले")],
    ["newest", t("Newest first", "सबसे नई पहले")],
    ["price_low", t("Lowest price first", "सबसे कम कीमत पहले")],
    ["price_high", t("Highest price first", "सबसे ज़्यादा कीमत पहले")],
    ["area_low", t("Smallest area first", "सबसे छोटा क्षेत्रफल पहले")],
    ["area_high", t("Largest area first", "सबसे बड़ा क्षेत्रफल पहले")],
    ["views", t("Most viewed first", "सबसे ज़्यादा देखी गई पहले")],
  ];
  const orMore = (count: string) => t(`${count} or more`, `${count} या अधिक`);
  const every: { name: string; many: boolean; choices: [string, string][] }[] = [
    {
      name: "sharing",
      many: true,
      choices: [
        ["1", t("Single", "एक")],
        ["2", t("Two", "दो")],
        ["3", t("Three or more", "तीन या ज़्यादा")],
      ],
    },
    { name: "meals", many: false, choices: [["1", t("Meals included", "खाना शामिल")]] },
    {
      name: "forWhom",
      many: true,
      choices: ["women", "men", "everyone"].map((whom) => [whom, factValue(lang, whom)]),
    },
    {
      name: "beds",
      many: true,
      choices: ["1", "2", "3", "4", "5"].map((count) => [count, count === "5" ? orMore("5") : count]),
    },
    { name: "bathrooms", many: false, choices: ["1", "2", "3", "4"].map((count) => [count, orMore(count)]) },
    {
      name: "furnishing",
      many: true,
      choices: [
        ["full", factValue(lang, "full")],
        ["part", factValue(lang, "part")],
        ["none", t("Unfurnished", "बिना फ़र्नीचर")],
      ],
    },
    {
      name: "floor",
      many: true,
      choices: [
        ["ground", t("Ground floor", "भूतल")],
        ["low", t("1 to 3", "1 से 3")],
        ["middle", t("4 to 9", "4 से 9")],
        ["high", t("10 and above", "10 और ऊपर")],
      ],
    },
    {
      name: "age",
      many: false,
      choices: ["1", "5", "10", "20"].map((years) => [
        years,
        t(`Up to ${years} ${years === "1" ? "year" : "years"}`, `${years} साल तक`),
      ]),
    },
    { name: "parking", many: false, choices: [["1", t("With parking", "पार्किंग के साथ")]] },
    {
      name: "facing",
      many: true,
      choices: ["n", "ne", "e", "se", "s", "sw", "w", "nw"].map((side) => [side, factValue(lang, side)]),
    },
    {
      name: "stage",
      many: false,
      choices: [
        ["ready", t("Ready to move in", "रहने के लिए तैयार")],
        ["building", t("Being built", "बन रही है")],
      ],
    },
    {
      name: "since",
      many: false,
      choices: [
        ["1", t("Since yesterday", "कल से")],
        ["7", t("Last 7 days", "पिछले 7 दिन")],
        ["30", t("Last 30 days", "पिछले 30 दिन")],
      ],
    },
    { name: "seen", many: false, choices: [["1", t("Seen by our staff", "हमारे कर्मचारी ने देखी")]] },
    {
      name: "noBrokerage",
      many: false,
      choices: [["1", t("No brokerage, says the seller", "विक्रेता के अनुसार ब्रोकरेज नहीं")]],
    },
  ];
  const pg = chosen.type === "pg";
  const facets = every.filter(({ name }) => (pg ? PG_FILTERS.includes(name) : !ONLY_PG.includes(name)));
  const chips = Object.keys(filterNames)
    .filter((key) => chosen[key] && !(key === "around" && chosen[key] !== "1"))
    .map((key) => {
      let value = chosen[key]!;
      if (key === "type") value = types(value);
      else if (key === "locality") value = placeName;
      else if (key === "seller" && Object.hasOwn(ROLES, value)) value = roleName(lang, value);
      else if (key === "near") value = t(`within ${chosen.within ?? 5} km`, `${chosen.within ?? 5} किमी के अंदर`);
      else if (key === "box" || key === "shape") value = "";
      else if (key === "around") {
        value = places[0]?.around?.map((one) => (lang === "hi" && one.nameHi) || one.nameEn).join(", ") ?? "";
      }
      const facet = facets.find(({ name }) => name === key);
      if (facet) {
        const names = new Map(facet.choices);
        value = value
          .split(",")
          .map((choice) => names.get(choice) ?? choice)
          .join(", ");
      }
      return { key, label: value ? `${filterNames[key]}: ${value}` : filterNames[key]! };
    });
  const without = (key: string) =>
    address({
      [key]: "",
      ...((key === "near" || key === "within") && { near: "", within: "", from: "", fromWords: "" }),
      ...(key === "around" && { around: "0" }),
      // The whole city is what a removed place falls back to, and without the city it is everywhere.
      ...(key === "locality" && { around: "", ...(chosen.locality === city?.id && { city: "any" }) }),
    });
  /** The same search around a point, which is only offered, and the way back to the name. */
  const byName = places.length === 1 && place!.kind === "locality" ? place : undefined;
  const centreOf = byName ?? (chosen.words && place) ?? undefined;
  const byDistance =
    centreOf && !chosen.near
      ? address({
          locality: "",
          around: "",
          words: "",
          box: "",
          shape: "",
          at: "",
          near: `${centreOf.longitude},${centreOf.latitude}`,
          within: "3",
          ...(byName ? { from: byName.id } : { from: centreOf.id, fromWords: chosen.words! }),
        })
      : undefined;
  const backToName =
    chosen.near && chosen.from
      ? address({
          near: "",
          within: "",
          from: "",
          fromWords: "",
          locality: chosen.from,
          ...(chosen.fromWords && { words: chosen.fromWords }),
        })
      : undefined;
  const panelFault = ["intent", "type", "minPrice", "maxPrice", "bedrooms", "seller", "minArea", "maxArea"].some(
    (key) => faults[key],
  );

  return {
    lang,
    chosen,
    faults,
    text,
    places,
    others,
    typed,
    unknownPlace,
    ...given,
    byDistance,
    backToName,
    mentions: byName ? (lang === "hi" && byName.nameHi) || byName.nameEn : chosen.words,
    askNearMe: text("nearme") === "1",
    nearMe: address({
      locality: "",
      around: "",
      near: "",
      within: "",
      from: "",
      fromWords: "",
      box: "",
      shape: "",
      at: "",
      nearme: "1",
    }),
    address,
    reply,
    minutes,
    page,
    filters,
    after,
    rent,
    placeName,
    center,
    types,
    summary,
    filterNames,
    unfielded,
    sorts,
    facets,
    chips,
    without,
    panelFault,
  };
}

export type Shown = Exclude<Awaited<ReturnType<typeof searchOf>>, string>;
