import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { PropertyCard } from "@/components/property-card";
import ui from "@/components/ui.module.css";
import { COPY } from "@/lib/copy";
import { parseMoney, priceRange } from "@/lib/format";
import { load, loadOrNull } from "@/lib/server-api";
import { isLanguage, type Language } from "@/lib/site";
import { pick, ROLES, roleName, TYPES, typeName } from "@/lib/text";
import type { Locality, SearchReply } from "@/lib/types";
import { SaveSearch, SearchMap } from "./parts";
import styles from "./search.module.css";

export async function generateMetadata({ params }: PageProps<"/[lang]/search">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? { title: COPY[lang].searchPage.title, robots: { index: false } } : {};
}

const PASS = [
  "box",
  "shape",
  "near",
  "within",
  "bedrooms",
  "minArea",
  "maxArea",
  "seller",
  "sort",
  "locality",
] as const;
type Query = Record<string, string>;

/** Turns what a person typed into exact filters. Whatever cannot be read is left out. */
async function read(raw: Record<string, string | string[] | undefined>, lang: Language) {
  const one = (key: string) => {
    const value = raw[key];
    return (typeof value === "string" ? value : value?.[0])?.trim() ?? "";
  };
  const query: Query = { intent: one("intent") === "rent" ? "rent" : "sale" };
  if (Object.hasOwn(TYPES, one("type"))) query.type = one("type");
  for (const key of PASS) if (one(key)) query[key] = one(key).slice(0, 4000);
  for (const key of ["minArea", "maxArea"]) if (!(Number(query[key]) > 0)) delete query[key];
  for (const key of ["minPrice", "maxPrice"] as const) {
    const paise = one(key) ? parseMoney(one(key)) : null;
    if (paise !== null && paise > 0) query[key] = String(paise);
  }
  const typed = one("place").slice(0, 80);
  let place: Locality | undefined;
  if (typed) {
    const found = await loadOrNull<{ items: Locality[] }>(`/localities?q=${encodeURIComponent(typed)}`, lang);
    place = found?.items[0];
    if (place) query.locality = place.id;
  } else if (query.locality) {
    place = (await loadOrNull<Locality>(`/localities/${query.locality}`, lang)) ?? undefined;
  }
  return { query, typed, place, text: one };
}

export default async function Search({ params, searchParams }: PageProps<"/[lang]/search">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const t = pick(lang);
  const { search } = COPY[lang];
  const raw = await searchParams;
  const { query, typed, place, text } = await read(raw, lang);
  const unknownPlace = typed !== "" && !place;
  const after = Number(text("after")) || 0;

  const address = (change: Query) => {
    // Links are read like typed text, so prices go back as typed, not as paise.
    const kept = { ...query };
    for (const key of ["minPrice", "maxPrice"] as const) if (kept[key]) kept[key] = text(key);
    const next = new URLSearchParams({ ...kept, ...change });
    for (const [key, value] of [...next]) if (!value) next.delete(key);
    return `/${lang}/search?${next}`;
  };
  const reply = unknownPlace
    ? null
    : await load<SearchReply>(
        `/search?${new URLSearchParams({ ...query, ...(after && { after: String(after) }) })}`,
        lang,
      ).catch(() => undefined);
  const rent = query.intent === "rent";
  const placeName = place ? (lang === "hi" && place.nameHi) || place.nameEn : typed;
  const kind = query.type ? typeName(lang, query.type) : t("Property", "संपत्ति");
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
    box: t("Map area", "नक्शे का हिस्सा"),
    shape: t("Drawn area", "बनाया हुआ हिस्सा"),
    near: t("Distance", "दूरी"),
  };

  const sorts = [
    ["best", t("Best checked first", "सबसे अच्छी जाँच पहले")],
    ["newest", t("Newest first", "सबसे नई पहले")],
    ["price_low", t("Lowest price first", "सबसे कम कीमत पहले")],
    ["price_high", t("Highest price first", "सबसे ज़्यादा कीमत पहले")],
  ];
  const chips = Object.keys(filterNames)
    .filter((key) => query[key])
    .map((key) => {
      let value = query[key]!;
      if (key === "type") value = typeName(lang, value);
      else if (key === "locality") value = placeName;
      else if (key === "seller") value = Object.hasOwn(ROLES, value) ? roleName(lang, value) : value;
      else if (key === "minPrice" || key === "maxPrice") value = text(key);
      else if (key === "box" || key === "shape" || key === "near") value = "";
      return { key, label: value ? `${filterNames[key]}: ${value}` : filterNames[key]! };
    });

  return (
    <Page lang={lang} path="/search">
      <div className={styles.bar}>
        <label className={styles.toggle}>
          <input type="checkbox" />
          {t("Filters", "फ़िल्टर")}
        </label>
        <form id="search-filters" className={styles.filters} action={`/${lang}/search`}>
          <label>
            <span>{search.intent}</span>
            <select name="intent" defaultValue={rent ? "rent" : "buy"}>
              <option value="buy">{search.buy}</option>
              <option value="rent">{search.rent}</option>
            </select>
          </label>
          <label className={styles.wide}>
            <span>{search.place}</span>
            <input name="place" type="search" defaultValue={placeName} placeholder={search.example} maxLength={80} />
          </label>
          <label>
            <span>{search.type}</span>
            <select name="type" defaultValue={query.type ?? "any"}>
              <option value="any">{search.types.any}</option>
              {Object.keys(TYPES).map((type) => (
                <option key={type} value={type}>
                  {typeName(lang, type)}
                </option>
              ))}
            </select>
          </label>
          {(["minPrice", "maxPrice"] as const).map((key, index) => (
            <label key={key}>
              <span>{filterNames[key]}</span>
              <input
                name={key}
                defaultValue={text(key)}
                placeholder={
                  index ? (rent ? "25,000" : t("60 lakh", "60 लाख")) : rent ? "10,000" : t("20 lakh", "20 लाख")
                }
              />
            </label>
          ))}
          <label>
            <span>{filterNames.bedrooms}</span>
            <select name="bedrooms" defaultValue={query.bedrooms ?? ""}>
              <option value="">{t("Any", "कोई भी")}</option>
              {[1, 2, 3, 4, 5].map((count) => (
                <option key={count} value={count}>
                  {t(`${count} or more`, `${count} या अधिक`)}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className={ui.button}>
            {search.submit}
          </button>
          <details className={styles.more} open={Boolean(query.seller || query.minArea || query.maxArea)}>
            <summary>{t("More filters", "और फ़िल्टर")}</summary>
            <div>
              <label>
                <span>{filterNames.seller}</span>
                <select name="seller" defaultValue={query.seller ?? ""}>
                  <option value="">{t("Anyone", "कोई भी")}</option>
                  {Object.keys(ROLES).map((role) => (
                    <option key={role} value={role}>
                      {roleName(lang, role)}
                    </option>
                  ))}
                </select>
              </label>
              {(["minArea", "maxArea"] as const).map((key) => (
                <label key={key}>
                  <span>
                    {filterNames[key]} ({t("sq ft", "वर्ग फुट")})
                  </span>
                  <input name={key} type="number" min="1" step="any" defaultValue={query[key]} />
                </label>
              ))}
            </div>
          </details>
          {!reply && query.sort && <input type="hidden" name="sort" value={query.sort} />}
        </form>
      </div>

      <h1 className={styles.title}>{summary}</h1>
      {chips.length > 0 && (
        <ul className={styles.chips} aria-label={t("Active filters", "लगे हुए फ़िल्टर")}>
          {chips.map(({ key, label }) => (
            <li key={key}>
              <a href={address({ [key]: "", ...(key === "near" && { within: "" }) })}>
                <span className={ui.hidden}>{t("Remove filter", "फ़िल्टर हटाएँ")} </span>
                {label} <span aria-hidden="true">×</span>
              </a>
            </li>
          ))}
        </ul>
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
          <a href={address({ place: "" })}>{t("Search everywhere", "हर जगह खोजें")}</a>
        </div>
      )}
      {reply === undefined && (
        <div className={`${ui.note} ${ui.alarm}`} role="alert">
          <p>
            <strong>{t("The search is not answering just now.", "खोज अभी जवाब नहीं दे रही है।")}</strong>
          </p>
          <a href={address({})}>{t("Try again", "फिर कोशिश करें")}</a>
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
              <label>
                <span>{t("Order", "क्रम")}</span>
                <select name="sort" form="search-filters" defaultValue={query.sort ?? "best"}>
                  {sorts.map(([value, name]) => (
                    <option key={value} value={value}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" form="search-filters" className={`${ui.button} ${ui.quiet}`}>
                {t("Sort", "क्रम लगाएँ")}
              </button>
              <SaveSearch lang={lang} name={summary} filters={query} />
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
              <a href={address({ [reply.relax.filter]: "" })}>{t("Remove that filter", "यह शर्त हटाएँ")}</a>
            </div>
          )}

          <div className={styles.split}>
            <div className={styles.side}>
              <SearchMap
                lang={lang}
                query={query}
                center={place ? [place.longitude, place.latitude] : [81.6296, 21.2514]}
                base={address({ box: "", shape: "" })}
              />
            </div>
            <div>
              {reply.advert && (
                <a className={styles.advert} href={`/${lang}/property/${reply.advert.propertyId}`}>
                  <strong>{t("Advert", "विज्ञापन")}</strong> {reply.advert.typedAddress},{" "}
                  {priceRange(reply.advert.pricePaise, reply.advert.pricePaise, lang, rent)}
                </a>
              )}

              <div className={styles.results}>
                {reply.items.map((item, index) => (
                  <PropertyCard
                    key={item.id}
                    lang={lang}
                    href={`/${lang}/property/${item.id}`}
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
                ))}
              </div>
              <nav className={`${ui.row} ${ui.between}`} aria-label={t("More results", "और नतीजे")}>
                {after > 0 ? (
                  <a href={address({ after: String(Math.max(0, after - 20)) })}>{t("Previous page", "पिछला पेज")}</a>
                ) : (
                  <span />
                )}
                {reply.next !== null && (
                  <a href={address({ after: String(reply.next) })}>{t("Next page", "अगला पेज")}</a>
                )}
              </nav>
            </div>
          </div>
        </>
      )}
    </Page>
  );
}
