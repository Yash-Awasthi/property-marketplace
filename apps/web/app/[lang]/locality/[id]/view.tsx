import { PriceLine } from "@/components/price-line";
import { type Registered, RegisteredPrices } from "@/components/registered-prices";
import ui from "@/components/ui.module.css";
import { money, month } from "@/lib/format";
import { kindFor, placeName, placePath } from "@/lib/paths";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import type { Locality } from "@/lib/types";
import type { Listings } from "../../in/[...place]/listings";
import type { Reviews } from "./reviews";
import { PlaceReviews } from "./reviews";
export type Place = Locality & { live: { sale?: number; rent?: number } };

import type { ReactNode } from "react";
import type { About } from "@/lib/page-data";
export interface Prices {
  minimumRecords: number;
  registered?: Registered[];
  items: { month: string; type: string; intent: string; recordCount: number; medianPaisePerSqft: number }[];
}

export const about = (lang: Language, place: Place): About => {
  const title = placeName(lang, place);
  const { sale = 0, rent = 0 } = place.live;
  return {
    lang,
    path: `/locality/${place.id}`,
    title,
    description: pick(lang)(
      `Property in ${title}: ${sale} for sale, ${rent} for rent, and asking prices.`,
      `${title} में संपत्ति: बिक्री के लिए ${sale}, किराए के लिए ${rent}, और माँगी गई कीमतें।`,
    ),
    index: sale + rent > 0,
  };
};

export function LocalityView({
  lang,
  place,
  prices,
  pages,
  reviews,
  own,
}: {
  lang: Language;
  place: Place;
  /** Null while they cannot be read. */
  prices: Prices | null;
  pages: Listings | null;
  reviews: Reviews | null;
  own?: ReactNode;
}) {
  const t = pick(lang);
  const kinds = new Map<string, Prices["items"]>();
  for (const row of prices?.items ?? []) {
    const key = `${row.type} ${row.intent}`;
    kinds.set(key, [...(kinds.get(key) ?? []), row]);
  }
  // The kinds with the most records say the most about a place.
  const charts = [...kinds]
    .filter(([, rows]) => rows.length > 2)
    .sort(([, a], [, b]) => b.at(0)!.recordCount - a.at(0)!.recordCount)
    .slice(0, 3)
    .map(([key, rows]) => ({
      key,
      name: `${typeName(lang, rows[0]!.type)}, ${rows[0]!.intent === "sale" ? t("sale", "बिक्री") : t("rent a month", "किराया प्रति माह")}`,
      points: [...rows]
        .sort((a, b) => a.month.localeCompare(b.month))
        .map((row) => ({
          time: Date.parse(row.month),
          value: row.medianPaisePerSqft,
          when: month(row.month, lang),
          text: t(
            `${money(row.medianPaisePerSqft, lang, true)} a sq ft`,
            `${money(row.medianPaisePerSqft, lang, true)} प्रति वर्ग फुट`,
          ),
        })),
    }));
  return (
    <div className={ui.parts}>
      <h1>{placeName(lang, place)}</h1>
      <div className={ui.row} style={{ marginTop: 22 }}>
        <a className={ui.button} href={`/${lang}/search?intent=buy&locality=${place.id}`}>
          {t(`${place.live.sale ?? 0} for sale`, `बिक्री के लिए ${place.live.sale ?? 0}`)}
        </a>
        <a className={`${ui.button} ${ui.quiet}`} href={`/${lang}/search?intent=rent&locality=${place.id}`}>
          {t(`${place.live.rent ?? 0} for rent`, `किराए के लिए ${place.live.rent ?? 0}`)}
        </a>
      </div>
      {pages && pages.others.length > 0 && (
        <p className={ui.links} style={{ marginTop: 22 }}>
          {pages.others.map(({ type, intent, count }) => (
            <a key={`${type}-${intent}`} href={placePath(lang, type, intent, place)}>
              {kindFor(lang, type, intent)} <span>{count}</span>
            </a>
          ))}
        </p>
      )}
      <section className={ui.section}>
        <h2>{t("Asking prices", "माँगी जा रही कीमतें")}</h2>
        {prices && (
          <p>
            {t(
              `The middle asking price for each square foot. These are not sale prices. A month appears only with ${prices.minimumRecords} or more records.`,
              `प्रति वर्ग फुट बीच की माँगी गई कीमत। यह असली बिक्री की कीमत नहीं है। महीना तभी दिखता है जब ${prices.minimumRecords} या अधिक रिकॉर्ड हों।`,
            )}
          </p>
        )}
        {prices?.items.length ? (
          <>
            {charts.map(({ key, name, points }) => (
              <div key={key} className={ui.stack}>
                <h3>{name}</h3>
                <PriceLine label={name} points={points} />
              </div>
            ))}
            <details>
              <summary>{t("All months as a table", "सभी महीने तालिका में")}</summary>
              <div className={ui.fit}>
                <table className={ui.table} data-stack="">
                  <thead>
                    <tr>
                      <th scope="col">{t("Month", "महीना")}</th>
                      <th scope="col">{t("Type", "प्रकार")}</th>
                      <th scope="col">{t("Per sq ft", "प्रति वर्ग फुट")}</th>
                      <th scope="col">{t("Records", "रिकॉर्ड")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prices.items.map((row) => (
                      <tr key={`${row.month}${row.type}${row.intent}`}>
                        <td data-label={t("Month", "महीना")}>{month(row.month, lang)}</td>
                        <td data-label={t("Type", "प्रकार")}>
                          {typeName(lang, row.type)},{" "}
                          {row.intent === "sale" ? t("sale", "बिक्री") : t("rent a month", "किराया प्रति माह")}
                        </td>
                        <td data-label={t("Per sq ft", "प्रति वर्ग फुट")}>{money(row.medianPaisePerSqft, lang, true)}</td>
                        <td data-label={t("Records", "रिकॉर्ड")}>{row.recordCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        ) : (
          <p>
            {!prices
              ? t("The prices cannot be shown at the moment.", "कीमतें अभी नहीं दिखाई जा सकतीं।")
              : t(
                  "There are too few records here to show an asking price.",
                  "माँगी गई कीमत दिखाने के लिए यहाँ अभी बहुत कम रिकॉर्ड हैं।",
                )}
          </p>
        )}
      </section>
      <RegisteredPrices lang={lang} rows={prices?.registered ?? []} />
      <PlaceReviews lang={lang} id={place.id} name={placeName(lang, place)} data={reviews} own={own} />
    </div>
  );
}
