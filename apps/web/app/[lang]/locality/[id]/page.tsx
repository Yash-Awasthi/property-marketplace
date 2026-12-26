import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Page } from "@/components/page";
import { type Registered, RegisteredPrices } from "@/components/registered-prices";
import { Scroll } from "@/components/scroll";
import ui from "@/components/ui.module.css";
import { money, month } from "@/lib/format";
import { pageData } from "@/lib/page-data";
import { kindFor, placeName, placePath } from "@/lib/paths";
import { load, loadOrNull } from "@/lib/server-api";
import { isLanguage, type Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import type { Locality } from "@/lib/types";
import type { Listings } from "../../in/[...place]/listings";
import { PlaceReviews } from "./reviews";

interface Prices {
  minimumRecords: number;
  registered?: Registered[];
  items: { month: string; type: string; intent: string; recordCount: number; medianPaisePerSqft: number }[];
}

/** Asked once for the title and the page, also when answers are not kept. */
const find = cache((id: string, lang: Language) =>
  loadOrNull<Locality & { live: { sale?: number; rent?: number } }>(`/localities/${encodeURIComponent(id)}`, lang),
);

export async function generateMetadata({ params }: PageProps<"/[lang]/locality/[id]">): Promise<Metadata> {
  const { lang, id } = await params;
  if (!isLanguage(lang)) return {};
  const place = await find(id, lang);
  if (!place) return {};
  const title = placeName(lang, place);
  const { sale = 0, rent = 0 } = place.live;
  return pageData({
    lang,
    path: `/locality/${place.id}`,
    title,
    description: pick(lang)(
      `Property in ${title}: ${sale} for sale, ${rent} for rent, and asking prices.`,
      `${title} में संपत्ति: बिक्री के लिए ${sale}, किराए के लिए ${rent}, और माँगी गई कीमतें।`,
    ),
    index: sale + rent > 0,
  });
}

export default async function LocalityPage({ params }: PageProps<"/[lang]/locality/[id]">) {
  const { lang, id } = await params;
  if (!isLanguage(lang)) notFound();
  const place = await find(id, lang);
  if (!place) notFound();
  const [prices, pages] = await Promise.all([
    load<Prices>(`/localities/${place.id}/prices`, lang),
    // Any one type and intent gives the list of all of them that have a page.
    load<Listings>(`/localities/${place.id}/listings?type=flat&intent=sale`, lang).catch(() => null),
  ]);
  const t = pick(lang);
  return (
    <Page lang={lang} path={`/locality/${id}`}>
      <h1>{placeName(lang, place)}</h1>
      <div className={`${ui.row} ${ui.section}`}>
        <a className={ui.button} href={`/${lang}/search?intent=buy&locality=${place.id}`}>
          {t(`${place.live.sale ?? 0} for sale`, `बिक्री के लिए ${place.live.sale ?? 0}`)}
        </a>
        <a className={`${ui.button} ${ui.quiet}`} href={`/${lang}/search?intent=rent&locality=${place.id}`}>
          {t(`${place.live.rent ?? 0} for rent`, `किराए के लिए ${place.live.rent ?? 0}`)}
        </a>
      </div>
      {pages && pages.others.length > 0 && (
        <p className={`${ui.row} ${ui.section}`}>
          {pages.others.map(({ type, intent, count }) => (
            <a key={`${type}-${intent}`} href={placePath(lang, type, intent, place)}>
              {kindFor(lang, type, intent)} ({count})
            </a>
          ))}
        </p>
      )}
      <section className={ui.section}>
        <h2>{t("Asking prices", "माँगी जा रही कीमतें")}</h2>
        <p className={ui.lead}>
          {t(
            `The middle asking price for each square foot. These are not sale prices. A month appears only with ${prices.minimumRecords} or more records.`,
            `प्रति वर्ग फुट बीच की माँगी गई कीमत। यह असली बिक्री की कीमत नहीं है। महीना तभी दिखता है जब ${prices.minimumRecords} या अधिक रिकॉर्ड हों।`,
          )}
        </p>
        {prices.items.length ? (
          <Scroll label={t("Asking prices by month", "महीने के हिसाब से माँगी गई कीमतें")}>
            <table className={ui.table}>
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
                    <td>{month(row.month, lang)}</td>
                    <td>
                      {typeName(lang, row.type)},{" "}
                      {row.intent === "sale" ? t("sale", "बिक्री") : t("rent a month", "किराया प्रति माह")}
                    </td>
                    <td>{money(row.medianPaisePerSqft, lang, true)}</td>
                    <td>{row.recordCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroll>
        ) : (
          <p>
            {t(
              "There are too few records here to show an asking price.",
              "माँगी गई कीमत दिखाने के लिए यहाँ अभी बहुत कम रिकॉर्ड हैं।",
            )}
          </p>
        )}
      </section>
      <RegisteredPrices lang={lang} rows={prices.registered ?? []} />
      <PlaceReviews lang={lang} id={place.id} name={placeName(lang, place)} />
    </Page>
  );
}
