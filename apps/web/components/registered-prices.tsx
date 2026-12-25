import ui from "@/components/ui.module.css";
import { day, money } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";

export interface Registered {
  localityId: string;
  nameEn: string;
  nameHi: string | null;
  type: string;
  periodFrom: string;
  periodTo: string;
  source: string;
  sourceDate: string;
  sales: number;
  medianPaisePerSqft: number;
  correctedAt: string | null;
}

/** Registered sale prices, always in a section of their own and never beside an asking price. */
export function RegisteredPrices({ lang, rows, places }: { lang: Language; rows: Registered[]; places?: boolean }) {
  const t = pick(lang);
  if (!rows.length) return null;
  return (
    <section className={ui.section}>
      <h2>{t("Registered sale prices", "रजिस्ट्री की बिक्री कीमतें")}</h2>
      <p className={ui.lead}>
        {t(
          "The middle price for each square foot of sales that were registered. These are not asking prices and not a valuation.",
          "दर्ज हुई बिक्रियों की प्रति वर्ग फुट बीच की कीमत। ये माँगी गई कीमतें नहीं हैं और मूल्यांकन भी नहीं हैं।",
        )}
      </p>
      <ul className={ui.items}>
        {rows.map((row) => (
          <li key={`${row.localityId}${row.type}${row.periodFrom}${row.source}`}>
            <p>
              {places ? (
                <a href={`/${lang}/locality/${row.localityId}`}>{(lang === "hi" && row.nameHi) || row.nameEn}</a>
              ) : (
                typeName(lang, row.type)
              )}
              : <strong>{money(row.medianPaisePerSqft, lang, true)}</strong>
            </p>
            <p className={ui.help}>
              {t(
                `${row.sales} sales from ${day(row.periodFrom, lang)} to ${day(row.periodTo, lang)}. Source: ${row.source}, ${day(row.sourceDate, lang)}.`,
                `${day(row.periodFrom, lang)} से ${day(row.periodTo, lang)} तक ${row.sales} बिक्री। स्रोत: ${row.source}, ${day(row.sourceDate, lang)}।`,
              )}
              {row.correctedAt && ` ${t("Corrected by the source.", "स्रोत ने सुधार किया है।")}`}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
