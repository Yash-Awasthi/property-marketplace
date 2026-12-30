import { PriceLine } from "@/components/price-line";
import ui from "@/components/ui.module.css";
import { money, month } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import styles from "./property.module.css";

/** Middle asking prices of the locality by month. The server leaves out months with too few records. */
export interface LocalPrices {
  minimumRecords: number;
  items: { month: string; type: string; intent: string; recordCount: number; medianPaisePerSqft: number }[];
}

/** This price beside the usual one here. Nothing is shown where the records are too few to say. */
export function PricePlace({
  lang,
  prices,
  type,
  intent,
  paise,
  areaSqft,
  place,
}: {
  lang: Language;
  prices: LocalPrices | null;
  type: string;
  intent: "sale" | "rent";
  paise: number;
  areaSqft: number;
  place: string;
}) {
  const t = pick(lang);
  const rows = (prices?.items ?? [])
    .filter((row) => row.type === type && row.intent === intent)
    .sort((a, b) => a.month.localeCompare(b.month));
  const usual = rows.at(-1);
  if (!usual || areaSqft <= 0) return null;
  const step = intent === "rent" ? 1 : 100;
  const rate = (value: number) => money(Math.round(value / step) * step, lang, true);
  const here = paise / areaSqft;
  const off = Math.round((here / usual.medianPaisePerSqft - 1) * 100);
  const most = Math.max(here, usual.medianPaisePerSqft);
  return (
    <section className={ui.section} id="price">
      <h2>{t(`Beside other prices in ${place}`, `${place} की दूसरी कीमतों के सामने`)}</h2>
      <p>
        <strong>
          {Math.abs(off) <= 3
            ? t("About the usual asking price here.", "यहाँ आम तौर पर माँगी जाने वाली कीमत के लगभग बराबर।")
            : off > 0
              ? t(`${off}% above the usual asking price here.`, `यहाँ की आम माँगी गई कीमत से ${off}% ज़्यादा।`)
              : t(`${-off}% below the usual asking price here.`, `यहाँ की आम माँगी गई कीमत से ${-off}% कम।`)}
        </strong>
      </p>
      <dl className={styles.scale}>
        {(
          [
            [t("This property", "यह संपत्ति"), here],
            [t("Usual here", "यहाँ आम तौर पर"), usual.medianPaisePerSqft],
          ] as const
        ).map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>
              <span style={{ width: `${(value / most) * 100}%` }} />
              {rate(value)}
            </dd>
          </div>
        ))}
      </dl>
      <PriceLine
        label={t("Middle asking price here by month", "महीने के हिसाब से यहाँ बीच की माँगी गई कीमत")}
        points={rows.map((row) => ({
          time: Date.parse(row.month),
          value: row.medianPaisePerSqft,
          when: month(row.month, lang),
          text: rate(row.medianPaisePerSqft),
        }))}
      />
      <p className={ui.help}>
        {t(
          `Per square foot. The middle asking price of ${usual.recordCount} properties, ${month(usual.month, lang)}. Asking prices are not sale prices. Age, floor and condition also change a price.`,
          `प्रति वर्ग फुट। ${month(usual.month, lang)} में ${usual.recordCount} संपत्तियों की बीच की माँगी गई कीमत। माँगी गई कीमत बिक्री की कीमत नहीं होती। उम्र, मंज़िल और हालत से भी कीमत बदलती है।`,
        )}
      </p>
    </section>
  );
}
