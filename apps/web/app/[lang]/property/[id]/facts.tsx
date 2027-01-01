import { Icon } from "@/components/icon";
import type { IconName } from "@/components/icon-names";
import ui from "@/components/ui.module.css";
import { BUSINESS_FACTS, isBusiness, ratesOf } from "@/lib/commercial";
import { money, sizeOf } from "@/lib/format";
import type { Language } from "@/lib/site";
import { factName, factText, factValue, pick } from "@/lib/text";
import styles from "./property.module.css";
import type { PageData } from "./shown";

const ICONS: Record<string, IconName> = {
  forWhom: "users",
  meals: "fork-knife",
  closesAt: "clock",
  floor: "stairs",
  facing: "compass",
  furnishing: "couch",
  readyBy: "crane",
};

export const isLand = (type: string) => type === "plot" || type === "farmland";

/** A seller writes 0 for a studio. */
const bedroomsOf = ({ type, bedrooms }: PageData, lang: Language) =>
  bedrooms ? String(bedrooms) : bedrooms === 0 && type === "flat" ? pick(lang)("Studio", "स्टूडियो") : null;

export function KeyFacts({
  property,
  lang,
  forSale,
  forRent,
}: {
  property: PageData;
  lang: Language;
  forSale: { low: number; high: number } | undefined;
  forRent?: { low: number; high: number } | undefined;
}) {
  const t = pick(lang);
  const perSqft = (paise: number) => money(Math.round(paise / property.areaSqft / 100) * 100, lang, true);
  const keyFacts: [string, string, IconName][] = [[t("Area", "क्षेत्रफल"), sizeOf(property, lang), "ruler"]];
  // A project has one starting price and the area of the whole site.
  const business = isBusiness(property.type);
  for (const [price, rent] of business
    ? ([
        [forRent, true],
        [forSale, false],
      ] as const)
    : []) {
    for (const rate of price ? ratesOf(price, property.areaSqft, property.details) : []) {
      // A rent of 45.50 a foot is not 46: on a large floor the difference is thousands a month.
      const step = rent ? 1 : 100;
      const each = (paise: number) => money(Math.round(paise / step) * step, lang, true);
      const on = rate.kind ? factValue(lang, rate.kind) : t("kind of area not given", "क्षेत्रफल का प्रकार नहीं बताया");
      keyFacts.push([
        rent
          ? t(`Rent a sq ft, ${on}`, `प्रति वर्ग फुट किराया, ${on}`)
          : t(`Price a sq ft, ${on}`, `प्रति वर्ग फुट कीमत, ${on}`),
        rate.low === rate.high ? each(rate.low) : `${each(rate.low)} - ${each(rate.high)}`,
        "currency-inr",
      ]);
    }
  }
  if (forSale && property.areaSqft > 0 && property.type !== "project" && !business) {
    const { low, high } = forSale;
    keyFacts.push([
      t("Price per sq ft", "प्रति वर्ग फुट कीमत"),
      low === high ? perSqft(low) : `${perSqft(low)} - ${perSqft(high)}`,
      "currency-inr",
    ]);
  }
  const bedrooms = bedroomsOf(property, lang);
  if (bedrooms) keyFacts.push([t("Bedrooms", "बेडरूम"), bedrooms, "bed"]);
  for (const key of ["forWhom", "meals", "closesAt", "floor", "facing", "furnishing", "readyBy"]) {
    const value = property.details[key];
    if (value === undefined || value === null || value === "") continue;
    keyFacts.push([factName(lang, key), factText(lang, key, value), ICONS[key]!]);
  }
  return (
    <dl className={styles.strip} id="overview">
      {keyFacts.map(([name, value, icon]) => (
        <div key={name}>
          <Icon name={icon} />
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Facts({ property, lang }: { property: PageData; lang: Language }) {
  const t = pick(lang);
  const land = isLand(property.type);
  const bedrooms = bedroomsOf(property, lang);
  const notGiven = t("Not given", "नहीं बताया");
  const { demonstration: _demonstration, area: _area, ...details } = property.details;
  const { landUse, roadWidthFt, ...rest } = details as typeof details & { landUse?: string; roadWidthFt?: number };
  const business = isBusiness(property.type);
  const missing = business ? BUSINESS_FACTS.filter((key) => details[key] === undefined) : [];
  // Land always shows these three in this order, so that a gap is seen.
  const ofLand: [string, string][] = land
    ? [
        [factName(lang, "landUse"), landUse ? factValue(lang, landUse) : notGiven],
        [
          t("Road access", "सड़क से पहुँच"),
          roadWidthFt ? t(`${roadWidthFt} ft road`, `${roadWidthFt} फुट की सड़क`) : notGiven,
        ],
        [
          t("Boundary", "सीमा"),
          property.boundaryGeojson
            ? t("Drawn on the map", "नक्शे पर बनाई गई")
            : property.exactPlace === false
              ? t("Not shown", "नहीं दिखाई गई")
              : notGiven,
        ],
      ]
    : [];
  const facts: [string, string][] = [
    [t("Area", "क्षेत्रफल"), sizeOf(property, lang)],
    ...ofLand,
    ...(bedrooms ? ([[t("Bedrooms", "बेडरूम"), bedrooms]] as [string, string][]) : []),
    ...(
      [
        [t("Khasra number", "खसरा नंबर"), property.identity.khasra],
        [t("Plot number", "प्लॉट नंबर"), property.identity.plot],
        ["ULPIN", property.identity.ulpin],
        [property.type === "pg" ? t("Name", "नाम") : t("Building", "इमारत"), property.identity.building],
        [t("Tower", "टावर"), property.identity.tower],
        [t("RERA number", "रेरा नंबर"), property.identity.reraNumber],
      ] as const
    ).flatMap(([name, value]) => (value ? [[name, value] as [string, string]] : [])),
    ...Object.entries(land ? rest : details).map(([key, value]): [string, string] => [
      factName(lang, key),
      factText(lang, key, value),
    ]),
    // A business sees every gap, because each of these can stop it from using the place.
    ...missing.map((key): [string, string] => [factName(lang, key), notGiven]),
  ];
  return (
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
      {(missing.length > 0 || ofLand.some(([, value]) => value === notGiven)) && (
        <p className={ui.help}>
          {t(
            "Not given means no seller has said. It does not mean yes or no. Check it on the ground.",
            "“नहीं बताया” का मतलब है कि किसी विक्रेता ने नहीं लिखा। इसका मतलब हाँ या ना नहीं है। मौके पर जाँचें।",
          )}
        </p>
      )}
      <p className={ui.help}>
        {t(
          "Facts come from the sellers unless a check above says otherwise.",
          "जहाँ ऊपर जाँच न लिखी हो, वहाँ जानकारी विक्रेताओं की दी हुई है।",
        )}
      </p>
    </section>
  );
}
