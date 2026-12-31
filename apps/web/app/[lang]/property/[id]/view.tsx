import type { ReactNode } from "react";
import { Icon } from "@/components/icon";
import { PriceLine } from "@/components/price-line";
import ui from "@/components/ui.module.css";
import { askedPrice, day, distance, money, sizeOf, viewed } from "@/lib/format";
import { homeName, type Intent, placeName } from "@/lib/paths";
import type { Language } from "@/lib/site";
import { pick, roleName, statusName } from "@/lib/text";
import { Facts, isLand, KeyFacts } from "./facts";
import { Land } from "./land";
import { type LocalPrices, PricePlace } from "./price-place";
import styles from "./property.module.css";
import { SellerRow } from "./seller-row";
import type { PageData } from "./shown";
import { VisitList } from "./visit-list";

/** What seed.ts writes at places that nobody has checked yet. */
const ROUGH = "approximate position, to be checked";

export interface History {
  prices: { intent: string; sellerRole: string; pricePaise: number; recordedAt: string }[];
  events: { intent: string; sellerRole: string; status: string; recordedAt: string }[];
}
export interface Distances {
  items: {
    kind: string;
    nameEn: string;
    nameHi: string | null;
    metres: number;
    source: string;
    seenOn: string | null;
    travel?: { way: "car" | "two_wheeler" | "bus"; metres: number; minutes: number; askedAt: string }[];
  }[];
}

const byRoad = (lang: Language, travel: NonNullable<Distances["items"][number]["travel"]>[number]) => {
  const t = pick(lang);
  const way = {
    car: t("by car", "कार से"),
    two_wheeler: t("by two-wheeler", "दोपहिया से"),
    bus: t("by bus", "बस से"),
  }[travel.way];
  return t(
    `By road ${way}: ${distance(travel.metres, lang)}, about ${travel.minutes} min (map supplier, ${day(travel.askedAt, lang)})`,
    `सड़क से ${way}: ${distance(travel.metres, lang)}, लगभग ${travel.minutes} मिनट (नक्शे की सेवा, ${day(travel.askedAt, lang)})`,
  );
};

/** No approved offer is left, so only the kind, size and locality may be shown. */
export const isClosed = (property: PageData) => property.page === "closed" || !property.available;

export const placeOf = (property: PageData, lang: Language) => (lang === "hi" && property.nameHi) || property.nameEn;

export const titleOf = (property: PageData, lang: Language) =>
  homeName(
    lang,
    property,
    placeName(lang, property),
    isClosed(property) ? [] : property.sellers.map((seller) => seller.intent as Intent),
  );

/** The parts that run in the browser. Astro starts only what it is given itself, so they come from outside. */
export interface Parts {
  save?: ReactNode;
  compare?: ReactNode;
  share?: ReactNode;
  live?: ReactNode;
  gallery?: ReactNode;
  map?: ReactNode;
  mine?: ReactNode;
  record?: ReactNode;
  /** One for each seller, in their order. */
  [contact: `contact${number}`]: ReactNode;
}

/** The sellers of one intent, with what they ask together. */
function pricesOf(property: PageData, lang: Language) {
  return (["sale", "rent"] as const).flatMap((intent) => {
    const all = property.sellers.flatMap((seller) => (seller.intent === intent ? (seller.pricePaise ?? []) : []));
    if (isClosed(property) || !all.length) return [];
    const low = Math.min(...all);
    const high = Math.max(...all);
    return [{ intent, low, high, text: askedPrice(property.type, low, high, lang, intent === "rent") }];
  });
}

export function sharedAs(property: PageData, lang: Language) {
  const title = titleOf(property, lang);
  const text = [title, sizeOf(property, lang), pricesOf(property, lang)[0]?.text].filter(Boolean).join(", ");
  return { title, text };
}

export const mapOf = (property: PageData, lang: Language) => ({
  place: placeName(lang, property),
  exact: property.exactPlace !== false,
  at: [property.longitude, property.latitude] as [number, number],
  shape: property.boundaryGeojson?.coordinates[0]?.slice(0, -1) ?? [],
});

interface Props extends Parts {
  property: PageData;
  lang: Language;
  history?: History | null;
  distances?: Distances | null;
  prices?: LocalPrices | null;
}

/** The whole page from data alone, so that a seller's preview shows what a buyer would see. */
export function PropertyView({
  property,
  lang,
  history = null,
  distances = null,
  prices: local = null,
  ...parts
}: Props) {
  const t = pick(lang);
  const closed = isClosed(property);
  const { preview } = property;
  const exact = property.exactPlace !== false;
  const Title = preview ? "h2" : "h1";
  const { demonstration } = property.details;
  const sellers = closed ? [] : property.sellers;
  // With one seller a report is about that seller's listing, so that a confirmed one counts against it.
  const about =
    new Set(sellers.map((seller) => seller.sellerId)).size === 1
      ? `type=offer&id=${sellers[0]!.offerId}`
      : `type=property&id=${property.id}`;
  const groups = (["sale", "rent"] as const)
    .map((intent) => ({ intent, sellers: sellers.filter((seller) => seller.intent === intent) }))
    .filter((group) => group.sellers.length);
  const latest = sellers
    .flatMap((seller) => seller.availabilityConfirmedAt ?? [])
    .sort()
    .at(-1);
  const reminders = property.rules?.reminders;
  const prices = pricesOf(property, lang);
  const forSale = prices.find((price) => price.intent === "sale");
  const forRent = prices.find((price) => price.intent === "rent");
  const hasHistory = !closed && history !== null && history.prices.length + history.events.length > 0;
  const only = sellers.length === 1 ? sellers[0] : undefined;

  // One seller's price at a time: two sellers in one line would look like a change.
  const teller = history?.prices[0];
  const course = (history?.prices ?? [])
    .filter((row) => row.intent === teller?.intent && row.sellerRole === teller.sellerRole)
    .map((row) => ({
      time: Date.parse(row.recordedAt),
      value: row.pricePaise,
      when: day(row.recordedAt, lang),
      text: money(row.pricePaise, lang),
    }))
    .sort((a, b) => a.time - b.time);
  const contactHref = only && !property.frozen ? `#contact-${only.offerId}` : "#sellers";
  const main = forSale ?? forRent;

  return (
    <>
      {demonstration === true && (
        <p className={`${ui.note} ${styles.demo}`}>
          <strong>{t("Demonstration only. This property does not exist.", "केवल नमूना। यह संपत्ति असल में नहीं है।")}</strong>
        </p>
      )}
      <div className={styles.top}>
        <header className={styles.head}>
          <div className={styles.title}>
            <Title>{titleOf(property, lang)}</Title>
            {!closed && <p className={styles.address}>{property.typedAddress}</p>}
            <p className={ui.help}>
              {sizeOf(property, lang)}
              {latest && t(`. Confirmed available ${day(latest, lang)}`, `। उपलब्धता की पुष्टि ${day(latest, lang)}`)}
            </p>
            {!closed && !preview && (
              <p className={ui.help} data-views="" hidden={!property.views}>
                <Icon name="eye" /> <span>{viewed(property.views, lang)}</span>
              </p>
            )}
          </div>
          {!closed && (
            <div className={styles.summary}>
              {prices.map(({ intent, text }) => (
                <p key={intent} className={styles.price}>
                  {text}
                  <span>{intent === "sale" ? t("for sale", "बिक्री के लिए") : t("for rent", "किराए के लिए")}</span>
                </p>
              ))}
              {/* With one seller this opens the message box, so contact takes two taps. */}
              {prices.length > 0 && !preview && (
                <a className={ui.button} href={contactHref}>
                  <Icon name="chat-circle" />
                  {property.frozen
                    ? t("See sellers", "विक्रेता देखें")
                    : only
                      ? t("Contact the seller", "विक्रेता से संपर्क करें")
                      : t("See sellers and contact", "विक्रेता देखें और संपर्क करें")}
                </a>
              )}
              {forSale && !preview && (
                <p className={styles.links}>
                  <a href={`/${lang}/tools#emi`}>
                    <Icon name="calculator" />
                    {t("EMI calculator", "ईएमआई कैलकुलेटर")}
                  </a>
                  <a href={`/${lang}/tools#cost`}>
                    <Icon name="receipt" />
                    {t("Cost of buying", "खरीदने का खर्च")}
                  </a>
                </p>
              )}
            </div>
          )}
          {!closed && !preview && (
            <div className={`${ui.row} ${styles.actions}`}>
              {parts.save}
              {parts.compare}
              {parts.share}
            </div>
          )}
        </header>
        {!closed && property.media.length > 0 && (
          <div className={styles.photos} data-beside="">
            {parts.gallery}
          </div>
        )}
      </div>
      {closed && (
        <div className={ui.note}>
          <p>
            <strong>{t("This property is no longer available.", "यह संपत्ति अब उपलब्ध नहीं है।")}</strong>
          </p>
          <p className={styles.links}>
            <a href={`/${lang}/search?locality=${property.localityId}`}>
              {t("See others nearby", "आस-पास की दूसरी संपत्तियाँ देखें")}
            </a>
            <a href={`/${lang}/locality/${property.localityId}`}>
              {t(`About ${placeOf(property, lang)}`, `${placeOf(property, lang)} के बारे में`)}
            </a>
          </p>
        </div>
      )}
      {!preview && parts.live}

      <div className={`${ui.parts} ${styles.body}`}>
        <KeyFacts property={property} lang={lang} forSale={forSale} forRent={forRent} />
        {!closed && property.project && (
          <p className={styles.links}>
            <a href={`/${lang}/projects/${property.project.id}`}>
              <Icon name="crane" />
              {property.project.id === property.id
                ? t("Compare unit types, prices and building work", "यूनिट के प्रकार, कीमतें और निर्माण कार्य देखें")
                : t(`Part of the project ${property.project.name}`, `${property.project.name} प्रोजेक्ट का हिस्सा`)}
            </a>
          </p>
        )}
        {closed ? (
          <p className={styles.links}>
            <a href={`/${lang}/report?type=property&id=${property.id}`}>
              {t("Report this property", "इस संपत्ति की शिकायत करें")}
            </a>
          </p>
        ) : (
          <>
            {!preview && (
              <nav className={styles.jump} aria-label={t("On this page", "इस पेज पर")}>
                <a href="#sellers">{t("Sellers", "विक्रेता")}</a>
                <a href="#facts">{t("Facts", "जानकारी")}</a>
                <a href="#place">{t("Map and nearby", "नक्शा और आस-पास")}</a>
                <a href="#papers">{t("Land record", "भूमि रिकॉर्ड")}</a>
                {hasHistory && <a href="#history">{t("History", "इतिहास")}</a>}
                <a href="#visit">{t("Visit", "विज़िट")}</a>
                <a href="#before-paying">{t("Before paying", "पैसे देने से पहले")}</a>
              </nav>
            )}
            <section className={ui.section} id="sellers">
              <h2>{t("Sellers of this property", "इस संपत्ति के विक्रेता")}</h2>
              <p className={ui.help}>
                {t(
                  "An owner whose papers we checked comes first, then more checks passed, then the latest confirmation. Nobody can pay to be higher. Only the seller you choose gets your message.",
                  "क्रम: पहले वह मालिक जिसके कागज़ हमने जाँचे, फिर जितनी जाँचें सही, फिर सबसे नई पुष्टि। पैसे देकर कोई ऊपर नहीं आ सकता। आपका संदेश केवल चुने हुए विक्रेता को जाता है।",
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
              <noscript>
                <p className={ui.note}>
                  {t(
                    "To send a message, turn on JavaScript in your browser.",
                    "संदेश भेजने के लिए अपने ब्राउज़र में JavaScript चालू करें।",
                  )}
                </p>
              </noscript>
              <ul className={styles.sellers}>
                {sellers.map((seller, index) => (
                  <SellerRow
                    key={seller.offerId}
                    first={index === 0}
                    seller={seller}
                    lang={lang}
                    property={property}
                    contact={parts[`contact${index}`]}
                  />
                ))}
              </ul>
              {!preview && !sellers.some((seller) => seller.proven) && (
                <p>
                  <a href={`/${lang}/account/claim/${property.id}`} rel="nofollow">
                    {t(
                      "Is this your property? Decide who may offer it.",
                      "क्या यह आपकी संपत्ति है? तय करें कि इसका प्रस्ताव कौन दे सकता है।",
                    )}
                  </a>
                </p>
              )}
            </section>

            {main && !preview && property.type !== "project" && property.type !== "pg" && (
              <PricePlace
                lang={lang}
                prices={local}
                type={property.type}
                intent={main.intent}
                paise={main.low}
                areaSqft={property.areaSqft}
                place={placeOf(property, lang)}
              />
            )}

            <Facts property={property} lang={lang} />

            <section className={ui.section} id="place">
              <h2>{exact ? t("Exact place", "सही जगह") : t("Locality on the map", "नक्शे पर इलाका")}</h2>
              {!exact && (
                <p className={ui.note}>
                  {t(
                    `The exact place is not shown. The pin is in the middle of ${placeOf(property, lang)}, not on the property.`,
                    `सही जगह नहीं दिखाई गई है। निशान ${placeOf(property, lang)} के बीच में है, संपत्ति पर नहीं।`,
                  )}
                </p>
              )}
              {parts.map}
              <p className={ui.help}>
                {exact &&
                  (property.locationFrom === "site_visit"
                    ? t("Our staff confirmed this place on site.", "हमारे कर्मचारी ने मौके पर इस जगह की पुष्टि की।")
                    : t(
                        "The seller placed this pin. Nobody from our side has visited.",
                        "यह निशान विक्रेता ने लगाया है। हमारी ओर से कोई मौके पर नहीं गया।",
                      ))}{" "}
                {t(
                  "Flat and door numbers are shared after a visit is confirmed.",
                  "फ़्लैट या दरवाज़े का नंबर विज़िट पक्की होने पर मिलता है।",
                )}
              </p>
              {exact && distances && distances.items.length > 0 && (
                <>
                  <p className={ui.help}>
                    {t(
                      "From a short list of places, so a nearer one may be missing. The way by road is longer.",
                      "यह जगहों की छोटी सूची से है, इसलिए कोई पास की जगह छूट सकती है। सड़क का रास्ता लंबा होता है।",
                    )}
                  </p>
                  <dl className={styles.near}>
                    {distances.items.map((item) => (
                      <div key={`${item.kind}-${item.nameEn}`}>
                        <dt>{(lang === "hi" && item.nameHi) || item.nameEn}</dt>
                        <dd>
                          {t(
                            `${distance(item.metres, lang)} in a straight line`,
                            `सीधी रेखा में ${distance(item.metres, lang)}`,
                          )}
                          {item.travel?.map((travel) => (
                            <div key={travel.way}>{byRoad(lang, travel)}</div>
                          ))}
                        </dd>
                        <dd>
                          {t("Place from:", "जगह का स्रोत:")}{" "}
                          {item.source === ROUGH ? t(ROUGH, "अनुमानित जगह, जाँच बाकी") : item.source}
                          {item.seenOn && `, ${day(item.seenOn, lang)}`}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </>
              )}
              {exact && !preview && parts.mine}
              <p className={styles.links}>
                <a href={`/${lang}/locality/${property.localityId}`}>
                  <Icon name="map-pin" />
                  {t(`About ${placeOf(property, lang)}`, `${placeOf(property, lang)} के बारे में`)}
                </a>
              </p>
            </section>

            <Land property={property} lang={lang} record={parts.record} />

            {history && hasHistory && (
              <section className={ui.section} id="history">
                <h2>{t("Price and status history", "कीमत और स्थिति का इतिहास")}</h2>
                <PriceLine steps label={t("Asked price over time", "समय के साथ माँगी गई कीमत")} points={course} />
                <div className={ui.fit}>
                  <table className={ui.table} data-stack="">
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
                            <td data-label={t("Date", "तारीख")}>{day(row.recordedAt, lang)}</td>
                            <td data-label={t("Seller", "विक्रेता")}>
                              {roleName(lang, row.sellerRole)},{" "}
                              {row.intent === "sale" ? t("sale", "बिक्री") : t("rent", "किराया")}
                            </td>
                            <td data-label={t("What changed", "क्या बदला")}>{row.text}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {!preview && (
              <VisitList lang={lang} id={property.id} type={property.type} rent={!forSale && Boolean(forRent)} />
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
                  ...(isLand(property.type) ? (reminders?.land[lang] ?? []) : []),
                  ...(property.type === "project" ? (reminders?.project?.[lang] ?? []) : []),
                  ...groups.flatMap(({ intent }) => reminders?.[intent][lang] ?? []),
                ].map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
              {!preview && (
                <p>
                  <a href={`/${lang}/report?${about}`}>{t("Report this property", "इस संपत्ति की शिकायत करें")}</a>
                </p>
              )}
            </section>
          </>
        )}
      </div>
    </>
  );
}
