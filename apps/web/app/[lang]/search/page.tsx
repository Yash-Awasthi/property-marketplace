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
    const next = new URLSearchParams({ ...query, ...change });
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
  const summary = [
    rent ? search.rent : search.buy,
    query.type ? typeName(lang, query.type) : search.types.any,
    placeName,
  ]
    .filter(Boolean)
    .join(", ");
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

  return (
    <Page lang={lang} path="/search">
      <h1>{summary}</h1>
      <form className={styles.filters} action={`/${lang}/search`}>
        <label>
          <span>{search.intent}</span>
          <select name="intent" defaultValue={rent ? "rent" : "buy"}>
            <option value="buy">{search.buy}</option>
            <option value="rent">{search.rent}</option>
          </select>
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
        <label className={styles.wide}>
          <span>{search.place}</span>
          <input name="place" type="search" defaultValue={placeName} placeholder={search.example} maxLength={80} />
        </label>
        <label>
          <span>{filterNames.minPrice}</span>
          <input
            name="minPrice"
            defaultValue={text("minPrice")}
            placeholder={rent ? "10,000" : t("20 lakh", "20 लाख")}
          />
        </label>
        <label>
          <span>{filterNames.maxPrice}</span>
          <input
            name="maxPrice"
            defaultValue={text("maxPrice")}
            placeholder={rent ? "25,000" : t("60 lakh", "60 लाख")}
          />
        </label>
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
        <label>
          <span>{t("Order", "क्रम")}</span>
          <select name="sort" defaultValue={query.sort ?? "best"}>
            <option value="best">{t("Best checked first", "सबसे अच्छी जाँच पहले")}</option>
            <option value="newest">{t("Newest first", "सबसे नई पहले")}</option>
            <option value="price_low">{t("Lowest price first", "सबसे कम कीमत पहले")}</option>
            <option value="price_high">{t("Highest price first", "सबसे ज़्यादा कीमत पहले")}</option>
          </select>
        </label>
        <button type="submit" className={ui.button}>
          {search.submit}
        </button>
      </form>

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
                    `${reply.total}${reply.more ? "+" : ""} संपत्तियाँ`,
                  )}{" "}
              <a href={`/${lang}/legal/ranking`}>{t("How the order works", "क्रम कैसे तय होता है")}</a>
            </p>
            <SaveSearch lang={lang} name={summary} filters={query} />
          </div>

          {reply.total === 0 && reply.relax && reply.relax.results > 0 && (
            <div className={ui.note}>
              <p>
                {t(
                  `Without “${filterNames[reply.relax.filter] ?? reply.relax.filter}” there would be ${reply.relax.results}.`,
                  `“${filterNames[reply.relax.filter] ?? reply.relax.filter}” के बिना ${reply.relax.results} मिलतीं।`,
                )}
              </p>
              <a href={address({ [reply.relax.filter]: "" })}>{t("Remove that filter", "यह शर्त हटाएँ")}</a>
            </div>
          )}

          <SearchMap
            lang={lang}
            query={query}
            center={place ? [place.longitude, place.latitude] : [81.6296, 21.2514]}
            base={address({ box: "", shape: "" })}
          />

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
            {reply.next !== null && <a href={address({ after: String(reply.next) })}>{t("Next page", "अगला पेज")}</a>}
          </nav>
        </>
      )}
    </Page>
  );
}
