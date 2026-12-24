import ui from "@/components/ui.module.css";
import { area, day, money } from "@/lib/format";
import type { Language } from "@/lib/site";
import { factName, factValue, pick } from "@/lib/text";
import type { Property } from "@/lib/types";
import styles from "./property.module.css";

export function KeyFacts({
  property,
  lang,
  forSale,
}: {
  property: Property;
  lang: Language;
  forSale: { low: number; high: number } | undefined;
}) {
  const t = pick(lang);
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
  return (
    <dl className={styles.strip} id="overview">
      {keyFacts.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Facts({ property, lang }: { property: Property; lang: Language }) {
  const t = pick(lang);
  const { demonstration: _demonstration, area: _area, ...details } = property.details;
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
      {property.media.length > 0 && (
        <p className={ui.help}>
          {t(
            "Facts come from the sellers unless a check above says otherwise.",
            "जहाँ ऊपर जाँच न लिखी हो, वहाँ जानकारी विक्रेताओं की दी हुई है।",
          )}
        </p>
      )}
    </section>
  );
}
