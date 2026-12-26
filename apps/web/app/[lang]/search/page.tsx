import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AdvertLine } from "@/components/advert";
import { Page } from "@/components/page";
import { PropertyCard } from "@/components/property-card";
import ui from "@/components/ui.module.css";
import { ApiError } from "@/lib/api";
import { numberOrText } from "@/lib/calculators";
import { COPY } from "@/lib/copy";
import { type FieldProblem, fieldText } from "@/lib/field-text";
import { parseMoney, priceRange } from "@/lib/format";
import { pageData } from "@/lib/page-data";
import { propertyPath } from "@/lib/paths";
import { load, loadOrNull } from "@/lib/server-api";
import { isLanguage, type Language, SITE_CENTER } from "@/lib/site";
import { factValue, pick, ROLES, roleName, TYPES, typeName } from "@/lib/text";
import type { Locality, SearchReply } from "@/lib/types";
import { Facets } from "./facets";
import { FilterToggle, KeptLink, SaveSearch, SearchMap } from "./parts";
import styles from "./search.module.css";

/** Only the two searches without a filter are offered to search engines. */
export async function generateMetadata({ params, searchParams }: PageProps<"/[lang]/search">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLanguage(lang)) return {};
  const set = Object.entries(await searchParams).filter(([, value]) => value && value !== "any");
  const intent = set.length === 1 && set[0]![0] === "intent" ? set[0]![1] : undefined;
  const plain = !set.length || intent === "buy" || intent === "sale" || intent === "rent";
  return pageData({
    lang,
    path: plain ? (intent === "rent" ? "/search?intent=rent" : "/search") : undefined,
    title: COPY[lang].searchPage.title,
    index: plain,
  });
}

/** What the address may hold besides the intent, the typed place and the page. */
const HELD = [
  "type",
  "locality",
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
  "words",
  "box",
  "shape",
  "near",
  "within",
  "sort",
  "view",
  "at",
  "saved",
] as const;
/** Several ticks of one group arrive as several values. */
const MANY = ["beds", "furnishing", "floor", "facing"];
/** These say how the page looks or which saved search it came from. The search itself does not know them. */
const PAGE_ONLY = ["view", "at", "saved"];
type Query = Record<string, string>;
type Faults = Record<string, string>;
type Raw = Record<string, string | string[] | undefined>;

/** "Civil Lines in Bilaspur", as the line that offers the other places writes it. */
function inDistrict(place: Locality, lang: Language) {
  const hindi = lang === "hi";
  const name = (hindi && place.nameHi) || place.nameEn;
  const district = (hindi && place.districtHi) || place.district;
  return pick(lang)(`${name} in ${district}`, `${district} में ${name}`);
}

/** A name with its district, which tells apart places of one name. */
function placeLabel(place: Locality, hindi: boolean) {
  const name = (hindi && place.nameHi) || place.nameEn;
  const district = (hindi && place.districtHi) || place.district;
  return district && district !== name ? `${name}, ${district}` : name;
}

/** `chosen` is what the address says, as typed. `asked` is what the search is asked. */
async function read(raw: Raw, lang: Language) {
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

  const typed = one("place").slice(0, 200);
  const ids = chosen.locality?.split(",").slice(0, 5) ?? [];
  const had = (
    await Promise.all(ids.map((id) => loadOrNull<Locality>(`/localities/${encodeURIComponent(id)}`, lang)))
  ).filter((found) => found !== null);
  const joined = (hindi: boolean) => had.map((place) => placeLabel(place, hindi)).join(", ");
  const named = [joined(false), joined(true)].some((name) => name && name.toLowerCase() === typed.toLowerCase());
  let places: Locality[] = had;
  /** Other places of the same name. */
  let others: Locality[] = [];
  if (typed && !named) {
    // "Civil Lines, Bilaspur" names the district too.
    const [name = "", district = ""] = typed.split(",").map((part) => part.trim().toLowerCase());
    const found = await loadOrNull<{ items: Locality[] }>(
      `/localities?q=${encodeURIComponent((name.length > 1 ? name : typed).slice(0, 80))}`,
      lang,
    );
    const items = found?.items ?? [];
    const meant = items.find((item) => [item.district, item.districtHi].some((d) => d && d.toLowerCase() === district));
    const best = meant ?? items[0];
    places = best ? [best] : [];
    others = items.filter((item) => item !== best && item.nameEn.toLowerCase() === best?.nameEn.toLowerCase());
    if (places[0]) chosen.locality = places[0].id;
    else delete chosen.locality;
  } else if (!typed && raw.place !== undefined && had.length) {
    // The field held the name of the place and was emptied.
    delete chosen.locality;
    places = [];
  }

  const asked: Query = { ...chosen };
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
  return { chosen, asked, faults, typed, places, others, text: one };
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
async function fromWords(said: string, lang: Language): Promise<Query> {
  const found = await loadOrNull<{ filters: Query }>(`/search/words?q=${encodeURIComponent(said)}`, lang);
  // Without an answer all of it is looked for among the names.
  if (!found) return { words: said };
  const { minPrice, maxPrice, ...rest } = found.filters;
  return {
    words: "",
    // What was said about bedrooms replaces what was chosen before.
    ...(rest.beds && { bedrooms: "" }),
    ...(rest.bedrooms && { beds: "" }),
    ...rest,
    ...(minPrice && { minPrice: written(minPrice, lang) }),
    ...(maxPrice && { maxPrice: written(maxPrice, lang) }),
  };
}

/** A value the server refuses is left out and named, and the search runs with the rest. */
async function ask(asked: Query, faults: Faults, lang: Language) {
  const sent = { ...asked };
  for (let turn = 0; turn < 3; turn++) {
    try {
      const reply = await load<SearchReply>(`/search?${new URLSearchParams(sent)}`, lang);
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

function Filter({
  name,
  label,
  fault,
  wide,
  children,
}: {
  name: string;
  label: string;
  fault: string | undefined;
  wide?: boolean;
  children: (props: { id: string; name: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode;
}) {
  const id = `search-${name}`;
  const about = `${id}-fault`;
  return (
    <div className={wide ? styles.wide : styles.field}>
      <label htmlFor={id}>
        <span>{label}</span>
        {children({ id, name, ...(fault && { "aria-invalid": true, "aria-describedby": about }) })}
      </label>
      {fault && (
        <p id={about} className={ui.fault}>
          {fault}
        </p>
      )}
    </div>
  );
}

/** A value from the address that is not among the options stays chosen, so that it is not lost. */
const options = (list: [string, string][], current: string | undefined) =>
  (current && !list.some(([value]) => value === current) ? [...list, [current, current]] : list).map(
    ([value, name]) => (
      <option key={value} value={value}>
        {name}
      </option>
    ),
  );

export default async function Search({ params, searchParams }: PageProps<"/[lang]/search">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const t = pick(lang);
  const { search } = COPY[lang];
  const raw = await searchParams;
  const { chosen, asked, faults, typed, places, others, text } = await read(raw, lang);
  const place = places[0];
  const unknownPlace = typed !== "" && !place;

  const address = (change: Query) => {
    const next = new URLSearchParams({ ...chosen, ...change });
    for (const [key, value] of [...next]) if (!value) next.delete(key);
    return `/${lang}/search?${next}`;
  };
  // What was written in words becomes filters in the address, each of which can then be changed or removed.
  const said = text("q").slice(0, 200);
  if (said) {
    const change = await fromWords(said, lang);
    redirect(address({ ...(unknownPlace && !change.locality && { place: typed }), ...change }));
  }
  const answer = unknownPlace ? null : await ask(asked, faults, lang);
  const reply = answer === null ? null : answer.reply;
  const sent = answer?.sent ?? asked;
  const minutes = answer?.wait && Math.ceil(answer.wait / 60);
  const { after: page, ...filters } = sent;
  const after = Number(page) || 0;

  const rent = chosen.intent === "rent";
  const placeName = places.length ? places.map((one) => placeLabel(one, lang === "hi")).join(", ") : typed;
  const points = reply?.items ?? [];
  const middle = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  const center: [number, number] = points.length
    ? [middle(points.map((item) => item.longitude)), middle(points.map((item) => item.latitude))]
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
      MANY.concat("bathrooms", "age", "parking", "stage", "since", "seen", "noBrokerage").map((key) => [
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
  ];
  const orMore = (count: string) => t(`${count} or more`, `${count} या अधिक`);
  const facets: { name: string; many: boolean; choices: [string, string][] }[] = [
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
      choices: ["1", "5", "10", "20"].map((years) => [years, t(`Up to ${years} years`, `${years} साल तक`)]),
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
        ["ready", t("Ready to move in", "रहने को तैयार")],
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
  const chips = Object.keys(filterNames)
    .filter((key) => chosen[key])
    .map((key) => {
      let value = chosen[key]!;
      if (key === "type") value = types(value);
      else if (key === "locality") value = placeName;
      else if (key === "seller" && Object.hasOwn(ROLES, value)) value = roleName(lang, value);
      else if (key === "near") value = t(`within ${chosen.within ?? 5} km`, `${chosen.within ?? 5} किमी के अंदर`);
      else if (key === "box" || key === "shape") value = "";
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
  const without = (key: string) => address({ [key]: "", ...((key === "near" || key === "within") && { within: "" }) });
  const panelFault = ["intent", "type", "minPrice", "maxPrice", "bedrooms", "seller", "minArea", "maxArea"].some(
    (key) => faults[key],
  );
  const held = (names: string[]) =>
    names.map((name) => chosen[name] && <input key={name} type="hidden" name={name} value={chosen[name]} />);

  return (
    <Page lang={lang} path="/search">
      <div className={styles.bar}>
        {/* Outside the panel, so that a small screen shows it without opening the filters. */}
        <div className={ui.field}>
          <label htmlFor="search-q">{t("Search in words", "शब्दों में खोजें")}</label>
          <div className={ui.row}>
            <input
              id="search-q"
              name="q"
              type="search"
              form="search-filters"
              className={ui.input}
              defaultValue={chosen.words}
              key={chosen.words}
              placeholder={t("2 bhk Shankar Nagar under 40 lakh", "शंकर नगर में 40 लाख तक 2 बीएचके")}
              maxLength={200}
              {...(faults.words && { "aria-invalid": true, "aria-describedby": "search-q-fault" })}
            />
            <button type="submit" form="search-filters" className={ui.button}>
              {t("Find", "ढूँढें")}
            </button>
          </div>
          {faults.words && (
            <p id="search-q-fault" className={ui.fault}>
              {faults.words}
            </p>
          )}
        </div>
        <FilterToggle label={t("Filters", "फ़िल्टर")} open={panelFault} />
        <form id="search-filters" className={styles.filters} action={`/${lang}/search`}>
          <Filter name="intent" label={search.intent} fault={faults.intent}>
            {(field) => (
              <select {...field} defaultValue={rent ? "rent" : "buy"}>
                <option value="buy">{search.buy}</option>
                <option value="rent">{search.rent}</option>
              </select>
            )}
          </Filter>
          <Filter
            name="place"
            label={search.place}
            wide
            fault={unknownPlace ? t("We do not know this place", "यह जगह हमें नहीं मिली") : undefined}
          >
            {(field) => (
              <input {...field} type="search" defaultValue={placeName} placeholder={search.example} maxLength={200} />
            )}
          </Filter>
          <Filter name="type" label={search.type} fault={faults.type}>
            {(field) => (
              <select {...field} defaultValue={chosen.type ?? "any"}>
                {options(
                  [
                    ["any", search.types.any],
                    ...Object.keys(TYPES).map((type) => [type, typeName(lang, type)]),
                    // Words may name two kinds, such as "flat or house".
                    ...(chosen.type?.includes(",") ? [[chosen.type, types(chosen.type)]] : []),
                  ] as [string, string][],
                  chosen.type,
                )}
              </select>
            )}
          </Filter>
          {(["minPrice", "maxPrice"] as const).map((key, index) => (
            <Filter key={key} name={key} label={filterNames[key]!} fault={faults[key]}>
              {(field) => (
                <input
                  {...field}
                  defaultValue={text(key)}
                  placeholder={
                    index ? (rent ? "25,000" : t("60 lakh", "60 लाख")) : rent ? "10,000" : t("20 lakh", "20 लाख")
                  }
                />
              )}
            </Filter>
          ))}
          <Filter name="bedrooms" label={filterNames.bedrooms!} fault={faults.bedrooms}>
            {(field) => (
              <select {...field} defaultValue={chosen.bedrooms ?? ""}>
                {options(
                  [
                    ["", t("Any", "कोई भी")],
                    ...[1, 2, 3, 4, 5].map((count): [string, string] => [
                      String(count),
                      t(`${count} or more`, `${count} या अधिक`),
                    ]),
                  ],
                  chosen.bedrooms,
                )}
              </select>
            )}
          </Filter>
          <button type="submit" className={ui.button}>
            {search.submit}
          </button>
          <Facets
            lang={lang}
            groups={facets.map((facet) => ({ ...facet, label: filterNames[facet.name]! }))}
            chosen={chosen}
            query={filters}
            open={["seller", "minArea", "maxArea", ...facets.map(({ name }) => name)].some(
              (key) => chosen[key] || faults[key],
            )}
          >
            <Filter name="seller" label={filterNames.seller!} fault={faults.seller}>
              {(field) => (
                <select {...field} defaultValue={chosen.seller ?? ""}>
                  {options(
                    [
                      ["", t("Anyone", "कोई भी")],
                      ...Object.keys(ROLES).map((role): [string, string] => [role, roleName(lang, role)]),
                    ],
                    chosen.seller,
                  )}
                </select>
              )}
            </Filter>
            {(["minArea", "maxArea"] as const).map((key) => (
              <Filter key={key} name={key} label={`${filterNames[key]} (${t("sq ft", "वर्ग फुट")})`} fault={faults[key]}>
                {(field) => <input {...field} inputMode="decimal" defaultValue={chosen[key]} />}
              </Filter>
            ))}
          </Facets>
          {held(["locality", "box", "shape", "near", "within", "saved"])}
          {/* With results, the order and the map give these themselves. */}
          {!reply && held(["sort", "view", "at"])}
        </form>
      </div>

      <h1 className={styles.title}>{summary}</h1>
      {chips.length > 0 && (
        <ul className={styles.chips} aria-label={t("Active filters", "लगे हुए फ़िल्टर")}>
          {chips.map(({ key, label }) => (
            <li key={key}>
              <KeptLink href={without(key)}>
                <span className={ui.hidden}>{t("Remove filter", "फ़िल्टर हटाएँ")} </span>
                {label} <span aria-hidden="true">×</span>
              </KeptLink>
            </li>
          ))}
        </ul>
      )}

      {Object.keys(unfielded)
        .filter((key) => faults[key])
        .map((key) => (
          <div key={key} className={`${ui.note} ${ui.alarm}`} role="alert">
            <p>
              <strong>{unfielded[key]}:</strong> {faults[key]}
            </p>
            <KeptLink href={without(key)}>
              {t("Search without it", "इसके बिना खोजें")}
              <span className={ui.hidden}>: {unfielded[key]}</span>
            </KeptLink>
          </div>
        ))}

      {places[0] && others.length > 0 && (
        <p className={ui.note}>
          {t("Did you mean", "क्या आपका मतलब था")}{" "}
          {others.map((other, index) => (
            <span key={other.id}>
              {index > 0 && ", "}
              <a href={address({ locality: other.id })}>{inDistrict(other, lang)}</a>
            </span>
          ))}
          ?
        </p>
      )}

      {unknownPlace && (
        <div className={ui.note}>
          <p>
            <strong>{t(`We do not know a place called “${typed}”.`, `हमें “${typed}” नाम की जगह नहीं मिली।`)}</strong>
          </p>
          <p>
            {t(
              "Check the spelling, or leave the place empty to see everything.",
              "वर्तनी जाँचें, या सब देखने के लिए जगह खाली छोड़ें।",
            )}
          </p>
          <a href={address({})}>{t("Search everywhere", "हर जगह खोजें")}</a>
        </div>
      )}
      {reply === undefined && (
        <div className={`${ui.note} ${ui.alarm}`} role="alert">
          <p>
            <strong>
              {minutes
                ? t(
                    `Too many searches from here. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
                    `यहाँ से बहुत बार खोज हुई। ${minutes} मिनट बाद फिर कोशिश करें।`,
                  )
                : t("The search is not answering just now.", "खोज अभी जवाब नहीं दे रही है।")}
            </strong>
          </p>
          <a href={address(page ? { after: page } : {})}>{t("Try again", "फिर कोशिश करें")}</a>
        </div>
      )}

      {reply && (
        <>
          <div className={`${ui.row} ${ui.between} ${styles.count}`}>
            <p role="status">
              {reply.total === 0
                ? t("Nothing matches this search yet.", "अभी इस खोज से कुछ मेल नहीं खाता।")
                : t(
                    `${reply.total}${reply.more ? "+" : ""} ${reply.total === 1 ? "property" : "properties"}`,
                    `${reply.total}${reply.more ? "+" : ""} ${reply.total === 1 ? "संपत्ति" : "संपत्तियाँ"}`,
                  )}{" "}
              <a href={`/${lang}/legal/ranking`}>{t("How the order works", "क्रम कैसे तय होता है")}</a>
            </p>
            <div className={styles.sort}>
              <Filter name="sort" label={t("Order", "क्रम")} fault={faults.sort}>
                {(field) => (
                  <select {...field} form="search-filters" defaultValue={chosen.sort ?? "best"}>
                    {options(sorts, chosen.sort)}
                  </select>
                )}
              </Filter>
              <button type="submit" form="search-filters" className={`${ui.button} ${ui.quiet}`}>
                {t("Sort", "क्रम लगाएँ")}
              </button>
              <SaveSearch lang={lang} name={summary} filters={filters} saved={chosen.saved} />
            </div>
          </div>

          {reply.total === 0 && reply.relax && reply.relax.results > 0 && (
            <div className={ui.note}>
              <p>
                {t(
                  `Without “${filterNames[reply.relax.filter] ?? reply.relax.filter}” there would be ${reply.relax.results}.`,
                  `“${filterNames[reply.relax.filter] ?? reply.relax.filter}” के बिना ${reply.relax.results} संपत्ति मिल सकती है।`,
                )}
              </p>
              <KeptLink href={without(reply.relax.filter)}>{t("Remove that filter", "यह शर्त हटाएँ")}</KeptLink>
            </div>
          )}

          <div className={styles.split}>
            <div className={styles.side}>
              <SearchMap
                lang={lang}
                query={filters}
                view={chosen.view}
                at={chosen.at}
                center={center}
                here={address({ box: "", view: "", at: "" })}
                base={address({ box: "", shape: "", view: "", at: "" })}
              />
            </div>
            <div>
              {reply.advert && <AdvertLine lang={lang} advert={reply.advert} rent={rent} />}

              <div className={styles.results}>
                {reply.items.map((item, index) => (
                  <div key={item.id}>
                    <PropertyCard
                      lang={lang}
                      href={propertyPath(lang, item)}
                      type={item.type}
                      address={item.typedAddress}
                      place={(lang === "hi" && item.nameHi) || item.nameEn}
                      areaSqft={item.areaSqft}
                      bedrooms={item.bedrooms}
                      prices={[{ low: item.low, high: item.high, rent }]}
                      sellers={item.sellers}
                      confirmed={item.confirmed}
                      frozen={item.frozen}
                      photo={item.photo}
                      photos={item.photos}
                      photoCount={item.photoCount}
                      first={index === 0}
                    />
                    {(item.allSellers > item.sellers || item.allLow !== item.low || item.allHigh !== item.high) && (
                      <p className={styles.note}>
                        {t(
                          `All ${item.allSellers} ${item.allSellers === 1 ? "seller" : "sellers"}: `,
                          `सभी ${item.allSellers} विक्रेता: `,
                        )}
                        {priceRange(item.allLow, item.allHigh, lang, rent)}
                      </p>
                    )}
                    {!item.exactPlace && (
                      <p className={styles.note}>{t("The map shows only the locality", "नक्शे पर सिर्फ़ इलाका दिखता है")}</p>
                    )}
                  </div>
                ))}
              </div>
              <nav className={`${ui.row} ${ui.between}`} aria-label={t("More results", "और नतीजे")}>
                {after > 0 ? (
                  <KeptLink href={address({ after: String(Math.max(0, after - 20)) })}>
                    {t("Previous page", "पिछला पेज")}
                  </KeptLink>
                ) : (
                  <span />
                )}
                {reply.next !== null && (
                  <KeptLink href={address({ after: String(reply.next) })}>{t("Next page", "अगला पेज")}</KeptLink>
                )}
              </nav>
              {reply.next === null && reply.items.length > 0 && (reply.more || chips.length > 0) && (
                <p className={ui.note}>
                  {!reply.more
                    ? t(
                        "That is everything that matches. To see more, remove a filter or choose a larger area.",
                        "मेल खाने वाली सब संपत्तियाँ यही हैं। और देखने के लिए कोई शर्त हटाएँ या बड़ा इलाका चुनें।",
                      )
                    : reply.suggest
                      ? t(
                          `Only the first ${reply.most} are listed. To see the rest, set “${filterNames[reply.suggest]}”.`,
                          `सिर्फ़ पहली ${reply.most} दिखाई जाती हैं। बाकी देखने के लिए “${filterNames[reply.suggest]}” चुनें।`,
                        )
                      : t(
                          `Only the first ${reply.most} are listed. To see the rest, narrow the price or the map area.`,
                          `सिर्फ़ पहली ${reply.most} दिखाई जाती हैं। बाकी देखने के लिए कीमत या नक्शे का हिस्सा छोटा करें।`,
                        )}
                </p>
              )}
            </div>
          </div>
        </>
      )}
    </Page>
  );
}
