import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { Gallery } from "@/components/gallery";
import { Page } from "@/components/page";
import { Scroll } from "@/components/scroll";
import ui from "@/components/ui.module.css";
import { area, day, distance, money, priceRange } from "@/lib/format";
import { load, loadOrNull } from "@/lib/server-api";
import { isLanguage, type Language } from "@/lib/site";
import { pick, roleName, statusName, typeName } from "@/lib/text";
import type { Property } from "@/lib/types";
import { Facts, KeyFacts } from "./facts";
import { Land } from "./land";
import { Compare, LiveNote, MyPlace, PropertyMap, Save } from "./parts";
import styles from "./property.module.css";
import { SellerRow } from "./seller-row";

const find = cache((id: string, lang: Language) =>
  loadOrNull<Property>(`/properties/${encodeURIComponent(id)}`, lang, true),
);

const placeOf = (property: Property, lang: Language) => (lang === "hi" && property.nameHi) || property.nameEn;
const titleOf = (property: Property, lang: Language) =>
  `${typeName(lang, property.type)}${property.bedrooms ? pick(lang)(`, ${property.bedrooms} ${property.bedrooms === 1 ? "bedroom" : "bedrooms"}`, `, ${property.bedrooms} बेडरूम`) : ""}, ${placeOf(property, lang)}`;

export async function generateMetadata({ params }: PageProps<"/[lang]/property/[id]">): Promise<Metadata> {
  const { lang, id } = await params;
  if (!isLanguage(lang)) return {};
  const property = await find(id, lang);
  if (!property || property.movedTo) return { robots: { index: false } };
  const demonstration = property.details.demonstration === true;
  return {
    title: titleOf(property, lang),
    description: property.typedAddress,
    robots: { index: property.available && !demonstration },
    alternates: { languages: { en: `/en/property/${id}`, hi: `/hi/property/${id}` } },
  };
}

interface History {
  prices: { intent: string; sellerRole: string; pricePaise: number; recordedAt: string }[];
  events: { intent: string; sellerRole: string; status: string; recordedAt: string }[];
}
interface Distances {
  items: { kind: string; nameEn: string; nameHi: string | null; metres: number }[];
}

export default async function PropertyPage({ params }: PageProps<"/[lang]/property/[id]">) {
  const { lang, id } = await params;
  if (!isLanguage(lang)) notFound();
  const property = await find(id, lang);
  if (!property) notFound();
  if (property.movedTo) permanentRedirect(`/${lang}/property/${property.movedTo}`);
  const [history, distances] = await Promise.all([
    load<History>(`/properties/${property.id}/history`, lang).catch(() => null),
    load<Distances>(`/properties/${property.id}/distances`, lang).catch(() => null),
  ]);

  const t = pick(lang);
  const land = property.type === "plot" || property.type === "farmland";
  const { demonstration } = property.details;
  const groups = (["sale", "rent"] as const)
    .map((intent) => ({ intent, sellers: property.sellers.filter((seller) => seller.intent === intent) }))
    .filter((group) => group.sellers.length);
  const latest = property.sellers
    .map((seller) => seller.availabilityConfirmedAt)
    .sort()
    .at(-1);
  const reminders = property.rules?.reminders;
  const prices = groups.map(({ intent, sellers }) => {
    const all = sellers.map((seller) => seller.pricePaise);
    const low = Math.min(...all);
    const high = Math.max(...all);
    return {
      intent,
      low,
      high,
      text:
        property.type === "project"
          ? t(`From ${money(low, lang)}`, `${money(low, lang)} से शुरू`)
          : priceRange(low, high, lang, intent === "rent"),
    };
  });
  const forSale = prices.find((price) => price.intent === "sale");
  const hasHistory = history !== null && history.prices.length + history.events.length > 0;

  return (
    <Page lang={lang} path={`/property/${property.id}`}>
      {demonstration === true && (
        <p className={ui.note}>
          <strong>{t("Demonstration only. This property does not exist.", "केवल नमूना। यह संपत्ति असल में नहीं है।")}</strong>
        </p>
      )}
      <header className={styles.head}>
        <div className={styles.title}>
          <h1>{titleOf(property, lang)}</h1>
          <p>{property.typedAddress}</p>
          <p className={ui.help}>
            {area(property.areaSqft, lang, property.type === "farmland")}
            {latest && t(`. Confirmed available ${day(latest, lang)}`, `। उपलब्धता की पुष्टि ${day(latest, lang)}`)}
          </p>
        </div>
        <div className={styles.summary}>
          {prices.map(({ intent, text }) => (
            <p key={intent} className={styles.price}>
              {text}
              <span>{intent === "sale" ? t("for sale", "बिक्री के लिए") : t("for rent", "किराए के लिए")}</span>
            </p>
          ))}
          {forSale && (
            <p className={styles.links}>
              <a href={`/${lang}/tools#emi`}>{t("EMI calculator", "ईएमआई कैलकुलेटर")}</a>
              <a href={`/${lang}/tools#cost`}>{t("Cost of buying", "खरीदने का खर्च")}</a>
            </p>
          )}
          <div className={ui.row}>
            <Save lang={lang} id={property.id} saved={property.saved} />
            <Compare lang={lang} id={property.id} />
          </div>
        </div>
      </header>
      {!property.available && (
        <div className={ui.note}>
          <p>
            <strong>{t("This property is no longer available.", "यह संपत्ति अब उपलब्ध नहीं है।")}</strong>
          </p>
          <a href={`/${lang}/search?locality=${property.localityId}`}>{t("See others nearby", "आस-पास की दूसरी देखें")}</a>
        </div>
      )}
      <LiveNote lang={lang} id={property.id} />
      {property.media.length > 0 && (
        <div className={styles.photos}>
          <Gallery media={property.media} title={titleOf(property, lang)} lang={lang} />
        </div>
      )}

      <div className={styles.body}>
        <div className={styles.main}>
          <KeyFacts property={property} lang={lang} forSale={forSale} />
          <nav className={styles.jump} aria-label={t("On this page", "इस पेज पर")}>
            <a href="#overview">{t("Overview", "सारांश")}</a>
            {property.available && <a href="#sellers">{t("Sellers", "विक्रेता")}</a>}
            <a href="#facts">{t("Facts", "जानकारी")}</a>
            <a href="#place">{t("Map and nearby", "नक्शा और आस-पास")}</a>
            <a href="#papers">{t("Land record", "भूमि रिकॉर्ड")}</a>
            {hasHistory && <a href="#history">{t("History", "इतिहास")}</a>}
            <a href="#before-paying">{t("Before paying", "पैसे देने से पहले")}</a>
          </nav>
          {property.available && (
            <section className={ui.section} id="sellers">
              <h2>{t("Sellers of this property", "इस संपत्ति के विक्रेता")}</h2>
              <p className={ui.lead}>
                {t(
                  "Ordered by checks passed, then by the latest confirmation. Nobody can pay to be higher. Only the seller you choose gets your message.",
                  "क्रम: जितनी जाँचें सही, फिर सबसे नई पुष्टि। पैसे देकर कोई ऊपर नहीं आ सकता। आपका संदेश केवल चुने हुए विक्रेता को जाता है।",
                )}
              </p>
              {property.frozen && (
                <p className={ui.note}>
                  {t(
                    "New contact is paused while we check a question about this property. Earlier chats still work.",
                    "इस संपत्ति से जुड़े एक सवाल की जाँच तक नया संपर्क रोका गया है। पुरानी बातचीत चलती रहेगी।",
                  )}
                </p>
              )}
              <ul className={styles.sellers}>
                {property.sellers.map((seller) => (
                  <SellerRow key={seller.offerId} seller={seller} lang={lang} property={property} />
                ))}
              </ul>
            </section>
          )}

          <Facts property={property} lang={lang} />

          <section className={ui.section} id="place">
            <h2>{t("Exact place", "सही जगह")}</h2>
            <PropertyMap
              lang={lang}
              at={[property.longitude, property.latitude]}
              shape={property.boundaryGeojson?.coordinates[0]?.slice(0, -1) ?? []}
            />
            <p className={ui.help}>
              {property.locationFrom === "site_visit"
                ? t("Our staff confirmed this place on site.", "हमारे कर्मचारी ने मौके पर इस जगह की पुष्टि की।")
                : t(
                    "The seller placed this pin. Nobody from our side has visited.",
                    "यह निशान विक्रेता ने लगाया है। हमारी ओर से कोई मौके पर नहीं गया।",
                  )}{" "}
              {t(
                "Flat and door numbers are shared after a visit is confirmed.",
                "फ़्लैट या दरवाज़े का नंबर विज़िट पक्की होने पर मिलता है।",
              )}
            </p>
            {distances && distances.items.length > 0 && (
              <dl className={ui.facts}>
                {distances.items.map((item) => (
                  <div key={item.nameEn}>
                    <dt>{(lang === "hi" && item.nameHi) || item.nameEn}</dt>
                    <dd>
                      {t(
                        `${distance(item.metres, lang)} in a straight line`,
                        `सीधी रेखा में ${distance(item.metres, lang)}`,
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <MyPlace lang={lang} id={property.id} />
            <a href={`/${lang}/locality/${property.localityId}`}>
              {t(`About ${placeOf(property, lang)}`, `${placeOf(property, lang)} के बारे में`)}
            </a>
          </section>

          <Land property={property} lang={lang} />

          {history && history.prices.length + history.events.length > 0 && (
            <section className={ui.section} id="history">
              <h2>{t("Price and status history", "कीमत और स्थिति का इतिहास")}</h2>
              <Scroll label={t("Price and status history", "कीमत और स्थिति का इतिहास")}>
                <table className={ui.table}>
                  <thead>
                    <tr>
                      <th scope="col">{t("Date", "तारीख")}</th>
                      <th scope="col">{t("Seller", "विक्रेता")}</th>
                      <th scope="col">{t("What changed", "क्या बदला")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ...history.prices.map((row) => ({ ...row, text: money(row.pricePaise, lang, true) })),
                      ...history.events.map((row) => ({ ...row, text: statusName(lang, row.status) })),
                    ]
                      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
                      .slice(0, 40)
                      .map((row, index) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: history rows never move
                        <tr key={index}>
                          <td>{day(row.recordedAt, lang)}</td>
                          <td>
                            {roleName(lang, row.sellerRole)},{" "}
                            {row.intent === "sale" ? t("sale", "बिक्री") : t("rent", "किराया")}
                          </td>
                          <td>{row.text}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </Scroll>
            </section>
          )}

          <section className={ui.section} id="before-paying">
            <h2>{t("Before you pay anyone", "किसी को पैसे देने से पहले")}</h2>
            <ul className={styles.advice}>
              <li>
                {t(
                  "Visit the place first. Never pay for a visit, gate pass or token.",
                  "पहले जगह देखें। विज़िट, गेट पास या टोकन के लिए पैसे न दें।",
                )}
              </li>
              {[
                ...(land ? (reminders?.land[lang] ?? []) : []),
                ...groups.flatMap(({ intent }) => reminders?.[intent][lang] ?? []),
              ].map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
            <p>
              <a href={`/${lang}/report?type=property&id=${property.id}`}>
                {t("Report this property", "इस संपत्ति की शिकायत करें")}
              </a>
            </p>
          </section>
        </div>
        {prices.length > 0 && (
          <aside className={styles.side} aria-label={t("Price and contact", "कीमत और संपर्क")}>
            <div>
              {prices.map(({ intent, text }) => (
                <p key={intent} className={styles.amount}>
                  {text}
                  <span> {intent === "sale" ? t("for sale", "बिक्री के लिए") : t("for rent", "किराए के लिए")}</span>
                </p>
              ))}
            </div>
            {property.available && (
              <a className={ui.button} href="#sellers">
                {property.frozen ? t("See sellers", "विक्रेता देखें") : t("See sellers and contact", "विक्रेता देखें और संपर्क करें")}
              </a>
            )}
          </aside>
        )}
      </div>
    </Page>
  );
}
