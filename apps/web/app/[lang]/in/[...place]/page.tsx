import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { JsonLd } from "@/components/json-ld";
import { Page } from "@/components/page";
import { PropertyCard } from "@/components/property-card";
import ui from "@/components/ui.module.css";
import { distance, money, month, priceRange } from "@/lib/format";
import { pageData, pageUrl } from "@/lib/page-data";
import { idAtEnd, PLACE_KINDS, placeHeading, placeKind, placeName, placePath, propertyPath } from "@/lib/paths";
import { load, loadOrNull } from "@/lib/server-api";
import { isLanguage, type Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { SearchReply } from "@/lib/types";
import styles from "../../search/search.module.css";
import type { Listings } from "./listings";

const find = cache(async (lang: Language, kind: string, last: string) => {
  const wanted = placeKind(kind);
  const id = idAtEnd(last);
  if (!wanted || !id) return null;
  const found = await loadOrNull<Listings>(
    `/localities/${id}/listings?type=${wanted.type}&intent=${wanted.intent}`,
    lang,
  );
  return found && { ...wanted, found };
});

const facts = (lang: Language, { found, intent }: NonNullable<Awaited<ReturnType<typeof find>>>) => {
  const t = pick(lang);
  if (found.low === null) return t("No listing here yet.", "अभी यहाँ कोई लिस्टिंग नहीं है।");
  const range = priceRange(found.low, found.high!, lang, intent === "rent");
  const one = found.count === 1;
  return t(
    `${found.count} ${one ? "property" : "properties"} listed. Asking prices: ${range}.`,
    `${found.count} ${one ? "संपत्ति लिस्ट है" : "संपत्तियाँ लिस्ट हैं"}। माँगी गई कीमत: ${range}।`,
  );
};

export async function generateMetadata({ params }: PageProps<"/[lang]/in/[...place]">): Promise<Metadata> {
  const { lang, place: parts } = await params;
  if (!isLanguage(lang) || parts.length !== 2) return {};
  const page = await find(lang, parts[0]!, parts[1]!);
  if (!page) return { robots: { index: false } };
  const { found, type, intent } = page;
  return pageData({
    lang,
    path: (to) => placePath(to, type, intent, found.place),
    title: placeHeading(lang, type, intent, found.place),
    description: facts(lang, page),
    index: found.enough,
    picture: { place: found.place.id, type, intent },
  });
}

export default async function PlacePage({ params }: PageProps<"/[lang]/in/[...place]">) {
  const { lang, place: parts } = await params;
  if (!isLanguage(lang) || parts.length !== 2) notFound();
  const page = await find(lang, parts[0]!, parts[1]!);
  if (!page) notFound();
  const { found, type, intent } = page;
  const { place } = found;
  const path = placePath(lang, type, intent, place);
  if (`/${lang}/in/${parts.join("/")}` !== path) permanentRedirect(path);

  const t = pick(lang);
  const list = await load<SearchReply>(`/search?intent=${intent}&type=${type}&locality=${place.id}`, lang).catch(
    () => null,
  );
  const named = (item: { nameEn: string; nameHi: string | null }) => (lang === "hi" && item.nameHi) || item.nameEn;
  const heading = placeHeading(lang, type, intent, place);
  const search = `/${lang}/search?intent=${intent === "rent" ? "rent" : "buy"}&type=${type}&locality=${place.id}`;
  const above = [...found.above].reverse();
  const crumbs = [...above.map((one) => ({ name: named(one), path: `/locality/${one.id}` })), { name: named(place) }];
  return (
    <Page lang={lang} path={path.slice(lang.length + 1)}>
      <nav aria-label={t("Places above", "ऊपर के इलाके")}>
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
            `Middle asking price in ${month(found.price.month, lang)}: ${money(found.price.medianPaisePerSqft, lang, true)} for each square foot, from ${found.price.recordCount} records. This is not a sale price.`,
            `${month(found.price.month, lang)} में बीच की माँगी गई कीमत: ${money(found.price.medianPaisePerSqft, lang, true)} प्रति वर्ग फुट, ${found.price.recordCount} रिकॉर्ड से। यह असली बिक्री की कीमत नहीं है।`,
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
      <p className={ui.row}>
        <a className={ui.button} href={search}>
          {t("Search with filters and map", "फ़िल्टर और नक्शे के साथ खोजें")}
        </a>
      </p>
      {list && list.items.length > 0 && (
        <div className={styles.results}>
          {list.items.map((item, at) => (
            <PropertyCard
              key={item.id}
              lang={lang}
              href={propertyPath(lang, item)}
              type={item.type}
              address={item.typedAddress}
              place={named(item)}
              areaSqft={item.areaSqft}
              bedrooms={item.bedrooms}
              prices={[{ low: item.low, high: item.high, rent: intent === "rent" }]}
              sellers={item.sellers}
              confirmed={item.confirmed}
              frozen={item.frozen}
              photo={item.photo}
              photos={item.photos}
              photoCount={item.photoCount}
              first={at === 0}
            />
          ))}
        </div>
      )}
      {list && list.total > list.items.length && (
        <p>
          <a href={search}>{t("See all of them", "सभी देखें")}</a>
        </p>
      )}

      {found.near.length > 0 && (
        <section className={ui.section}>
          <h2>{t("Near places", "आस-पास के इलाके")}</h2>
          <ul>
            {found.near.map((one) => (
              <li key={one.id}>
                <a href={placePath(lang, type, intent, { ...one, district: place.district })}>
                  {named(one)} ({one.count})
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {found.others.some((one) => one.type !== type || one.intent !== intent) && (
        <section className={ui.section}>
          <h2>{t(`Also in ${named(place)}`, `${named(place)} में और भी`)}</h2>
          <ul>
            {found.others
              .filter((one) => one.type !== type || one.intent !== intent)
              .map((one) => (
                <li key={`${one.type}-${one.intent}`}>
                  <a href={placePath(lang, one.type, one.intent, place)}>
                    {t(
                      `${PLACE_KINDS[one.type].en} for ${one.intent}`,
                      `${one.intent === "sale" ? "बिक्री" : "किराए"} के लिए ${PLACE_KINDS[one.type].hi}`,
                    )}{" "}
                    ({one.count})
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
          <ul>
            {found.landmarks.map((one) => (
              <li key={`${one.kind}-${one.nameEn}`}>
                {named(one)}, {distance(one.km * 1000, lang)}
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
    </Page>
  );
}
