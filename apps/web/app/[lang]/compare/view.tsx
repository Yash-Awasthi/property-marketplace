import type { ReactNode } from "react";
import { Scroll } from "@/components/scroll";
import ui from "@/components/ui.module.css";
import { confirmedOn } from "@/lib/compare";
import { askedPrice, day, sizeOf } from "@/lib/format";
import { propertyPath } from "@/lib/paths";
import type { Language } from "@/lib/site";
import { factName, factText, pick, typeName } from "@/lib/text";
import type { CompareCard } from "@/lib/types";

export const removes = (items: CompareCard[], index: number, lang: Language, fromAddress: boolean) => {
  const item = items[index]!;
  return { id: item.id, ids: items.map((other) => other.id), fromAddress, name: nameOf(item, lang) };
};
const nameOf = (item: CompareCard, lang: Language) =>
  `${typeName(lang, item.type)}, ${(lang === "hi" && item.nameHi) || item.nameEn}`;

export function CompareView({
  lang,
  items,
  ...parts
}: {
  lang: Language;
  items: CompareCard[];
  [remove: `remove${number}`]: ReactNode;
}) {
  const t = pick(lang);
  const unknown = <span className={ui.help}>{t("Not given", "नहीं बताया")}</span>;
  const gone = <span className={ui.help}>{t("Not available", "अब उपलब्ध नहीं")}</span>;
  const price = (type: string, low: number | null, high: number | null, rent: boolean) =>
    low === null || high === null ? t("Not offered", "उपलब्ध नहीं") : askedPrice(type, low, high, lang, rent);
  const confirmed = (item: CompareCard) => {
    const at = confirmedOn(item);
    return at ? day(at, lang) : gone;
  };
  const facts = [...new Set(items.flatMap((item) => Object.keys(item.details)))].filter(
    (key) => !["area", "demonstration"].includes(key),
  );

  return (
    <>
      <h1>{t("Compare properties", "संपत्तियों की तुलना")}</h1>
      {items.length ? (
        <Scroll label={t("Compare properties", "संपत्तियों की तुलना")}>
          <table className={ui.table}>
            <thead>
              <tr>
                <th scope="col">
                  <span className={ui.hidden}>{t("Fact", "जानकारी")}</span>
                </th>
                {items.map((item, index) => (
                  <th key={item.id} scope="col">
                    <a href={propertyPath(lang, item)}>{nameOf(item, lang)}</a>
                    {parts[`remove${index}`]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(
                [
                  [
                    t("To buy", "खरीदने की कीमत"),
                    (item) => (item.page === "closed" ? gone : price(item.type, item.saleLow, item.saleHigh, false)),
                  ],
                  [
                    t("To rent", "किराया"),
                    (item) => (item.page === "closed" ? gone : price(item.type, item.rentLow, item.rentHigh, true)),
                  ],
                  [t("Area", "क्षेत्रफल"), (item) => sizeOf(item, lang)],
                  [t("Bedrooms", "बेडरूम"), (item) => item.bedrooms ?? unknown],
                  [t("Address", "पता"), (item) => item.typedAddress || gone],
                  [t("Sellers", "विक्रेता"), (item) => (item.page === "closed" ? gone : item.sellers)],
                  [t("Confirmed available", "उपलब्धता की पुष्टि"), confirmed],
                  ...facts.map(
                    (key) =>
                      [
                        factName(lang, key),
                        (item: CompareCard) =>
                          item.details[key] === undefined ? unknown : factText(lang, key, item.details[key]),
                      ] as const,
                  ),
                ] as (readonly [string, (item: CompareCard) => React.ReactNode])[]
              ).map(([name, value]) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  {items.map((item) => (
                    <td key={item.id}>{value(item)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      ) : (
        <p className={ui.lead}>
          {t(
            "Open a property and choose “Compare”. You can compare up to four.",
            "कोई संपत्ति खोलें और “तुलना करें” चुनें। चार तक की तुलना हो सकती है।",
          )}{" "}
          <a href={`/${lang}/search`}>{t("Search", "खोजें")}</a>
        </p>
      )}
    </>
  );
}
