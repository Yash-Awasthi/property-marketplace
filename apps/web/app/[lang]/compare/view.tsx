import type { ReactNode } from "react";
import { Icon, typeIcon } from "@/components/icon";
import ui from "@/components/ui.module.css";
import { confirmedOn } from "@/lib/compare";
import { askedPrice, day, sizeOf } from "@/lib/format";
import { propertyPath } from "@/lib/paths";
import type { Language } from "@/lib/site";
import { factName, factText, pick, typeName } from "@/lib/text";
import type { CompareCard } from "@/lib/types";
import styles from "./compare.module.css";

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
  const unknown = t("Not given", "नहीं बताया");
  const gone = t("Not available", "अब उपलब्ध नहीं");
  const price = (type: string, low: number | null, high: number | null, rent: boolean) =>
    low === null || high === null ? t("Not offered", "उपलब्ध नहीं") : askedPrice(type, low, high, lang, rent);
  const confirmed = (item: CompareCard) => {
    const at = confirmedOn(item);
    return at ? day(at, lang) : gone;
  };
  const facts = [...new Set(items.flatMap((item) => Object.keys(item.details)))].filter(
    (key) => !["area", "demonstration"].includes(key),
  );
  const rows: [string, (item: CompareCard) => string][] = [
    [
      t("To buy", "खरीदने की कीमत"),
      (item) => (item.page === "closed" ? gone : price(item.type, item.saleLow, item.saleHigh, false)),
    ],
    [
      t("To rent", "किराया"),
      (item) => (item.page === "closed" ? gone : price(item.type, item.rentLow, item.rentHigh, true)),
    ],
    [t("Area", "क्षेत्रफल"), (item) => sizeOf(item, lang)],
    [t("Bedrooms", "बेडरूम"), (item) => (item.bedrooms === null ? unknown : String(item.bedrooms))],
    [t("Address", "पता"), (item) => item.typedAddress || gone],
    [t("Sellers", "विक्रेता"), (item) => (item.page === "closed" ? gone : String(item.sellers))],
    [t("Confirmed available", "उपलब्धता की पुष्टि"), confirmed],
    ...facts.map((key): [string, (item: CompareCard) => string] => [
      factName(lang, key),
      (item) => (item.details[key] === undefined ? unknown : factText(lang, key, item.details[key])),
    ]),
  ];

  return (
    <div className={styles.compare}>
      <h1>{t("Compare properties", "संपत्तियों की तुलना")}</h1>
      {items.length ? (
        <>
          {items.length > 1 && (
            <label className={`${ui.tick} ${styles.only}`}>
              <input type="checkbox" data-only-different="" />
              <span>{t("Show only what is different", "सिर्फ़ वही दिखाएँ जो अलग है")}</span>
            </label>
          )}
          <div className={ui.fit}>
            <table className={`${ui.table} ${styles.table}`} data-stack="">
              <thead>
                <tr>
                  <th scope="col">
                    <span className={ui.hidden}>{t("Fact", "जानकारी")}</span>
                  </th>
                  {items.map((item, index) => {
                    const photo = item.photo?.[0];
                    return (
                      <th key={item.id} scope="col">
                        <div className={styles.top}>
                          <a href={propertyPath(lang, item)}>
                            {photo ? (
                              <img
                                src={photo.url}
                                srcSet={item.photo?.map((one) => `${one.url} ${one.width}w`).join(", ")}
                                sizes="(max-width: 720px) 100vw, 300px"
                                width={photo.width}
                                height={photo.height}
                                alt=""
                              />
                            ) : (
                              <span className={styles.none}>
                                <Icon name={typeIcon(item.type)} size={40} />
                              </span>
                            )}
                            <span>{nameOf(item, lang)}</span>
                          </a>
                          {parts[`remove${index}`]}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map(([name, value]) => {
                  const values = items.map(value);
                  const same = items.length > 1 && values.every((one) => one === values[0]);
                  return (
                    <tr key={name} data-same={same ? "" : undefined}>
                      <th scope="row">{name}</th>
                      {items.map((item, index) => (
                        <td
                          key={item.id}
                          data-label={nameOf(item, lang)}
                          data-empty={values[index] === unknown || values[index] === gone ? "" : undefined}
                        >
                          {values[index]}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className={ui.stack} style={{ justifyItems: "start", marginTop: 14 }}>
          <p className={ui.lead}>
            {t(
              "Open a property and choose “Compare”. You can compare up to four.",
              "कोई संपत्ति खोलें और “तुलना करें” चुनें। चार तक की तुलना हो सकती है।",
            )}
          </p>
          <a className={ui.button} href={`/${lang}/search`}>
            <Icon name="magnifying-glass" />
            {t("Search", "खोजें")}
          </a>
        </div>
      )}
    </div>
  );
}
