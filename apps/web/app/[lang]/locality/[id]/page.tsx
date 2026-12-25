import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { Scroll } from "@/components/scroll";
import ui from "@/components/ui.module.css";
import { money, month } from "@/lib/format";
import { load, loadOrNull } from "@/lib/server-api";
import { isLanguage } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import type { Locality } from "@/lib/types";

interface Prices {
  minimumRecords: number;
  items: { month: string; type: string; intent: string; recordCount: number; medianPaisePerSqft: number }[];
}

export async function generateMetadata({ params }: PageProps<"/[lang]/locality/[id]">): Promise<Metadata> {
  const { lang, id } = await params;
  if (!isLanguage(lang)) return {};
  const place = await loadOrNull<Locality>(`/localities/${encodeURIComponent(id)}`, lang);
  return place ? { title: `${(lang === "hi" && place.nameHi) || place.nameEn}, ${place.district}` } : {};
}

export default async function LocalityPage({ params }: PageProps<"/[lang]/locality/[id]">) {
  const { lang, id } = await params;
  if (!isLanguage(lang)) notFound();
  const place = await loadOrNull<Locality & { live: { sale?: number; rent?: number } }>(
    `/localities/${encodeURIComponent(id)}`,
    lang,
  );
  if (!place) notFound();
  const prices = await load<Prices>(`/localities/${place.id}/prices`, lang);
  const t = pick(lang);
  const name = (lang === "hi" && place.nameHi) || place.nameEn;
  return (
    <Page lang={lang} path={`/locality/${id}`}>
      <h1>
        {name}, {place.district}
      </h1>
      <div className={`${ui.row} ${ui.section}`}>
        <a className={ui.button} href={`/${lang}/search?intent=buy&locality=${place.id}`}>
          {t(`${place.live.sale ?? 0} for sale`, `बिक्री के लिए ${place.live.sale ?? 0}`)}
        </a>
        <a className={`${ui.button} ${ui.quiet}`} href={`/${lang}/search?intent=rent&locality=${place.id}`}>
          {t(`${place.live.rent ?? 0} for rent`, `किराए के लिए ${place.live.rent ?? 0}`)}
        </a>
      </div>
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
    </Page>
  );
}
