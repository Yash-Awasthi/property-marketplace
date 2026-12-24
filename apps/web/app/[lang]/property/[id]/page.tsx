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
import { checkLimit, checkName, factName, factValue, pick, roleName, statusName, typeName } from "@/lib/text";
import type { Property, Seller } from "@/lib/types";
import { Compare, Contact, LandRecord, LiveNote, MyPlace, PropertyMap, Save } from "./parts";
import styles from "./property.module.css";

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
  const { demonstration, area: _area, ...details } = property.details;
  const groups = (["sale", "rent"] as const)
    .map((intent) => ({ intent, sellers: property.sellers.filter((seller) => seller.intent === intent) }))
    .filter((group) => group.sellers.length);
  const latest = property.sellers
    .map((seller) => seller.availabilityConfirmedAt)
    .sort()
    .at(-1);
  const facts: [string, string][] = [
    [t("Area", "क्षेत्रफल"), area(property.areaSqft, lang, property.type === "farmland")],
    ...(property.bedrooms ? ([[t("Bedrooms", "बेडरूम"), String(property.bedrooms)]] as [string, string][]) : []),
    ...(
      [
        [t("Khasra number", "खसरा नंबर"), property.identity.khasra],
        [t("Plot number", "प्लॉट नंबर"), property.identity.plot],
        ["ULPIN", property.identity.ulpin],
        [t("Building", "इमारत"), property.identity.building],
        [t("Tower", "टावर"), property.identity.tower],
        [t("RERA number", "रेरा नंबर"), property.identity.reraNumber],
      ] as const
    ).flatMap(([name, value]) => (value ? [[name, value] as [string, string]] : [])),
    ...Object.entries(details).map(([key, value]): [string, string] => [
      factName(lang, key),
      key === "readyBy"
        ? day(String(value), lang)
        : key === "roadWidthFt"
          ? `${value} ${t("ft", "फुट")}`
          : factValue(lang, String(value)),
    ]),
  ];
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
  const perSqft = (paise: number) => money(Math.round(paise / property.areaSqft / 100) * 100, lang, true);
  const keyFacts: [string, string][] = [
    [t("Area", "क्षेत्रफल"), area(property.areaSqft, lang, property.type === "farmland")],
  ];
  // A project has one starting price and the area of the whole site.
  if (forSale && property.areaSqft > 0 && property.type !== "project") {
    const { low, high } = forSale;
    keyFacts.push([
      t("Price per sq ft", "प्रति वर्ग फुट कीमत"),
      low === high ? perSqft(low) : `${perSqft(low)} - ${perSqft(high)}`,
    ]);
  }
  if (property.bedrooms) keyFacts.push([t("Bedrooms", "बेडरूम"), String(property.bedrooms)]);
  for (const key of ["floor", "facing", "furnishing", "readyBy"]) {
    const value = property.details[key];
    if (value === undefined || value === null || value === "") continue;
    keyFacts.push([factName(lang, key), key === "readyBy" ? day(String(value), lang) : factValue(lang, String(value))]);
  }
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
          <dl className={styles.strip} id="overview">
            {keyFacts.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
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

          <section className={ui.section} id="facts">
            <h2>{t("Facts", "जानकारी")}</h2>
            <dl className={ui.facts}>
              {facts.map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>
                    <span>{value}</span>
                    {value === property.identity.reraNumber && (
                      <a className={styles.rera} href={`/${lang}/rera`}>
                        {t("About RERA", "रेरा के बारे में")}
                      </a>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
            {property.media.length > 0 && (
              <p className={ui.help}>
                {t(
                  "Facts come from the sellers unless a check above says otherwise.",
                  "जहाँ ऊपर जाँच न लिखी हो, वहाँ जानकारी विक्रेताओं की दी हुई है।",
                )}
              </p>
            )}
          </section>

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

          {property.rules?.farmlandBuyers && (
            <section className={ui.section}>
              <h2>{t("Who may buy this farmland", "यह खेती की ज़मीन कौन खरीद सकता है")}</h2>
              <p>{property.rules.farmlandBuyers[lang]}</p>
            </section>
          )}
          <LandRecord lang={lang} id={property.id} />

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

function SellerRow({ seller, lang, property }: { seller: Seller; lang: Language; property: Property }) {
  const t = pick(lang);
  const rent = seller.intent === "rent";
  const { stampDutyPercent, registrationPercent } = property.rules ?? {};
  const moveIn =
    seller.pricePaise + (seller.depositPaise ?? 0) + (seller.maintenancePaise ?? 0) + (seller.brokeragePaise ?? 0);
  const taxes =
    stampDutyPercent && registrationPercent
      ? (seller.pricePaise * (stampDutyPercent.standard + registrationPercent)) / 100
      : null;
  const badges = [
    ...seller.checks.map((check) => ({
      ...check,
      how:
        check.provider === "document_review"
          ? t("Papers reviewed by our staff", "हमारे कर्मचारी ने कागज़ देखे")
          : check.provider,
    })),
    ...seller.authority.map((check) => ({
      ...check,
      expiresAt: null,
      how: t("Reviewed by our staff", "हमारे कर्मचारी ने देखा"),
    })),
    ...(seller.liveVideoAt
      ? [
          {
            kind: "live_video",
            checkedAt: seller.liveVideoAt,
            expiresAt: null,
            how: t("Live video with our staff", "हमारे कर्मचारी के साथ लाइव वीडियो"),
          },
        ]
      : []),
  ];
  return (
    <li>
      <div className={styles.who}>
        <h3>
          <a href={`/${lang}/seller/${seller.sellerId}`}>{seller.name}</a>
        </h3>
        <p>
          {roleName(lang, seller.role)}, {rent ? t("for rent", "किराए के लिए") : t("for sale", "बिक्री के लिए")}
          {seller.reviews.count > 0 &&
            t(
              `. Rated ${seller.reviews.average} of 5 by ${seller.reviews.count}`,
              `। ${seller.reviews.count} लोगों की रेटिंग ${seller.reviews.average}/5`,
            )}
        </p>
      </div>
      <div className={styles.terms}>
        <p className={styles.amount}>
          {money(seller.pricePaise, lang, true)}
          {rent && <span>{t(" a month", " प्रति माह")}</span>}
        </p>
        {rent ? (
          <details>
            <summary>
              {t("To move in:", "शुरू में देना होगा:")} {money(moveIn, lang, true)}
            </summary>
            <dl>
              <Term name={t("First month", "पहला महीना")} value={money(seller.pricePaise, lang, true)} />
              <Term name={t("Deposit", "जमा राशि")} value={money(seller.depositPaise ?? 0, lang, true)} />
              <Term
                name={t("Maintenance a month", "रखरखाव प्रति माह")}
                value={money(seller.maintenancePaise ?? 0, lang, true)}
              />
              <Term name={t("Brokerage", "ब्रोकरेज")} value={money(seller.brokeragePaise ?? 0, lang, true)} />
              {seller.availableFrom && (
                <Term name={t("Available from", "कब से")} value={day(seller.availableFrom, lang)} />
              )}
              <Term
                name={t("Notice period", "नोटिस")}
                value={t(`${seller.noticePeriodDays} days`, `${seller.noticePeriodDays} दिन`)}
              />
            </dl>
          </details>
        ) : (
          taxes !== null && (
            <details>
              <summary>
                {t("With taxes, about", "टैक्स सहित लगभग")}{" "}
                {money(Math.round((seller.pricePaise + taxes) / 1e6) * 1e6, lang)}
              </summary>
              <p>
                {t(
                  `Estimate: stamp duty ${stampDutyPercent!.standard}% (${stampDutyPercent!.women}% for women) and registration ${registrationPercent}%. Check the current rate at the registry.`,
                  `अनुमान: स्टांप शुल्क ${stampDutyPercent!.standard}% (महिलाओं के लिए ${stampDutyPercent!.women}%) और पंजीयन ${registrationPercent}%। मौजूदा दर रजिस्ट्री कार्यालय से जाँचें।`,
                )}
              </p>
            </details>
          )
        )}
        <p className={ui.help}>
          {t(`Updated ${day(seller.updatedAt, lang)}`, `बदला गया ${day(seller.updatedAt, lang)}`)}
        </p>
      </div>
      <div className={styles.badges}>
        {badges.map((badge) => (
          <details key={`${badge.kind}-${badge.how}`}>
            <summary>{checkName(lang, badge.kind)}</summary>
            <p>
              {badge.how}, {day(badge.checkedAt, lang)}.
              {badge.expiresAt && ` ${t("Valid until", "मान्य तब तक")} ${day(badge.expiresAt, lang)}.`}
            </p>
            <p>{checkLimit(lang, badge.kind)}</p>
          </details>
        ))}
        {seller.siteVisit && (
          <p>
            {t("Staff visit", "कर्मचारी की विज़िट")} {day(seller.siteVisit.visitedAt, lang)} ({seller.siteVisit.staff})
          </p>
        )}
      </div>
      {seller.description && <p className={styles.words}>{seller.description}</p>}
      {(property.rules?.papers.length ?? 0) > 0 && (
        <details className={styles.words}>
          <summary>
            {t("Papers:", "कागज़:")}{" "}
            {t(
              `${seller.papers.filter((paper) => paper.result === "passed").length} of ${property.rules!.papers.length} reviewed`,
              `${property.rules!.papers.length} में से ${seller.papers.filter((paper) => paper.result === "passed").length} जाँचे गए`,
            )}
          </summary>
          <ul>
            {property.rules!.papers.map((paper) => {
              const state = seller.papers.find((item) => item.kind === paper.kind)?.result;
              return (
                <li key={paper.kind}>
                  {paper[lang]}:{" "}
                  <strong>
                    {state === "passed"
                      ? t("reviewed", "जाँचा गया")
                      : state === "pending"
                        ? t("given, not reviewed yet", "दिया गया, जाँच बाकी")
                        : t("missing, ask the seller", "नहीं दिया, विक्रेता से माँगें")}
                  </strong>
                </li>
              );
            })}
          </ul>
        </details>
      )}
      <div className={styles.contact}>
        {!property.frozen && <Contact lang={lang} offerId={seller.offerId} name={seller.name} />}
        <a href={`/${lang}/report?type=offer&id=${seller.offerId}`}>{t("Report", "शिकायत")}</a>
      </div>
    </li>
  );
}

function Term({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  );
}
