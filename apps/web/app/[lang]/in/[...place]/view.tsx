import { JsonLd } from "@/components/json-ld";
import { cardOf, PropertyCard } from "@/components/property-card";
import ui from "@/components/ui.module.css";
import { distance, money, month, priceRange } from "@/lib/format";
import { pageUrl } from "@/lib/page-data";
import { type Intent, type Kind, kindFor, placeHeading, placeName, placePath } from "@/lib/paths";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { SearchReply } from "@/lib/types";
import { Top } from "../../search/fields";
import styles from "../../search/search.module.css";
import type { Listings } from "./listings";

export interface Found {
  found: Listings;
  type: Kind;
  intent: Intent;
}

import type { About } from "@/lib/page-data";

export const facts = (lang: Language, { found, intent }: Found) => {
  const t = pick(lang);
  if (found.low === null) return t("No listing here yet.", "अभी यहाँ कोई लिस्टिंग नहीं है।");
  const range = priceRange(found.low, found.high!, lang, intent === "rent");

  return t(
    `${found.count} ${found.count === 1 ? "property" : "properties"} listed. Asking prices: ${range}.`,
    `${found.count} ${found.count === 1 ? "संपत्ति डाली गई है" : "संपत्तियाँ डाली गई हैं"}। माँगी गई कीमत: ${range}।`,
  );
};

export const about = (lang: Language, page: Found): About => {
  const { found, type, intent } = page;
  return {
    lang,
    path: (to) => placePath(to, type, intent, found.place),
    title: placeHeading(lang, type, intent, found.place),
    description: facts(lang, page),
    index: found.enough,
    picture: { place: found.place.id, type, intent },
  };
};

export function PlaceView({ lang, page, list }: { lang: Language; page: Found; list: SearchReply | null }) {
  const t = pick(lang);
  const { found, type, intent } = page;
  const { place } = found;
  const path = placePath(lang, type, intent, place);
  const named = (item: { nameEn: string; nameHi: string | null }) => (lang === "hi" && item.nameHi) || item.nameEn;
  const monthly = intent === "rent" ? t(" a month", " प्रति माह") : "";
  const heading = placeHeading(lang, type, intent, place);
  const search = `/${lang}/search?intent=${intent === "rent" ? "rent" : "buy"}&type=${type}&locality=${place.id}`;
  const above = [...found.above].reverse();
  const crumbs = [...above.map((one) => ({ name: named(one), path: `/locality/${one.id}` })), { name: named(place) }];
  return (
    <div className={ui.parts}>
      <nav className={ui.help} aria-label={t("Places above", "ऊपर के इलाके")}>
        <p className={ui.row}>
          {above.map((one) => (
            <a key={one.id} href={`/${lang}/locality/${one.id}`}>
              {named(one)}
            </a>
          ))}
          <a href={`/${lang}/locality/${place.id}`}>{named(place)}</a>
        </p>
      </nav>
      <h1>{heading}</h1>
      <p className={ui.lead}>{facts(lang, page)}</p>
      {found.price && (
        <p>
          {t(
            `Middle asking price in ${month(found.price.month, lang)}: ${money(found.price.medianPaisePerSqft, lang, true)} for each square foot${monthly}, from ${found.price.recordCount} records. This is not a sale price.`,
            `${month(found.price.month, lang)} में बीच की माँगी गई कीमत: ${money(found.price.medianPaisePerSqft, lang, true)} प्रति वर्ग फुट${monthly}, ${found.price.recordCount} रिकॉर्ड से। यह असली बिक्री की कीमत नहीं है।`,
          )}
        </p>
      )}
      {!found.enough && (
        <p className={ui.note}>
          {t(
            "There are only a few listings of this kind here. A search shows more of the area around.",
            "यहाँ इस तरह की बहुत कम लिस्टिंग हैं। खोज में आस-पास का और इलाका दिखता है।",
          )}
        </p>
      )}
      <p className={ui.row} style={{ marginBlock: "22px 40px" }}>
        <a className={ui.button} href={search}>
          {t("Search with filters and map", "फ़िल्टर और नक्शे के साथ खोजें")}
        </a>
      </p>
      <Top shown={{ lang, reply: list, rent: intent === "rent" }} />
      {list && list.items.length > 0 && (
        <div className={styles.results}>
          {list.items.map((item, at) => (
            <PropertyCard
              key={item.id}
              {...cardOf(lang, item, intent === "rent")}
              first={at === 0 && !list.top.length}
            />
          ))}
        </div>
      )}
      {list && list.total > list.items.length + list.top.length && (
        <p>
          <a href={search}>{t("See all of them", "सभी देखें")}</a>
        </p>
      )}

      {found.near.length > 0 && (
        <section className={ui.section}>
          <h2>{t("Near places", "आस-पास के इलाके")}</h2>
          <ul className={ui.links}>
            {found.near.map((one) => (
              <li key={one.id}>
                <a href={placePath(lang, type, intent, { ...one, district: place.district })}>
                  {named(one)} <span>{one.count}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {found.others.some((one) => one.type !== type || one.intent !== intent) && (
        <section className={ui.section}>
          <h2>{t(`Also in ${named(place)}`, `${named(place)} में और भी`)}</h2>
          <ul className={ui.links}>
            {found.others
              .filter((one) => one.type !== type || one.intent !== intent)
              .map((one) => (
                <li key={`${one.type}-${one.intent}`}>
                  <a href={placePath(lang, one.type, one.intent, place)}>
                    {kindFor(lang, one.type, one.intent)} <span>{one.count}</span>
                  </a>
                </li>
              ))}
          </ul>
        </section>
      )}
      {found.landmarks.length > 0 && (
        <section className={ui.section}>
          <h2>{t("Known places around", "आस-पास की जानी-पहचानी जगहें")}</h2>
          <p className={ui.help}>
            {t(
              `Straight distance from the middle of ${named(place)}, from a short list of places.`,
              `${named(place)} के बीच से सीधी दूरी, जगहों की छोटी सूची से।`,
            )}
          </p>
          <ul className={ui.points}>
            {found.landmarks.map((one) => (
              <li key={`${one.kind}-${one.nameEn}`}>
                <strong>{named(one)}</strong> {distance(one.km * 1000, lang)}
              </li>
            ))}
          </ul>
        </section>
      )}

      <JsonLd
        data={{
          "@type": "BreadcrumbList",
          itemListElement: crumbs.map((crumb, at) => ({
            "@type": "ListItem",
            position: at + 1,
            name: crumb.name,
            item: "path" in crumb ? pageUrl(lang, crumb.path) : pageUrl(lang, `/locality/${place.id}`),
          })),
        }}
      />
      <JsonLd
        data={{
          "@type": "CollectionPage",
          name: heading,
          url: pageUrl(lang, path.slice(lang.length + 1)),
          about: {
            "@type": "Place",
            name: placeName(lang, place),
          },
        }}
      />
    </div>
  );
}
