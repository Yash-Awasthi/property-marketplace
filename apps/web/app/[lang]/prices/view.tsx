import { type Registered, RegisteredPrices } from "@/components/registered-prices";
import ui from "@/components/ui.module.css";
import { money } from "@/lib/format";
import type { About } from "@/lib/page-data";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import styles from "./prices.module.css";

const TYPES = ["flat", "home", "plot", "farmland", "commercial_unit", "building"];

export interface Prices {
  minimum: number;
  registered?: Registered[];
  moreRegistered?: boolean;
  items: {
    id: string;
    nameEn: string;
    nameHi: string | null;
    records: number;
    low: number | null;
    middle: number | null;
    high: number | null;
  }[];
}

export function askedOf(query: Record<string, string | string[] | undefined>) {
  const intent = query.intent === "rent" ? "rent" : "sale";
  const type = TYPES.find((value) => value === query.type) ?? "flat";
  const page = /^[1-9]\d{0,2}$/.test(String(query.page)) ? Number(query.page) : 1;
  return { intent, type, page };
}
type Asked = ReturnType<typeof askedOf>;

export const about = (lang: Language, plain: boolean): About => ({
  lang,
  path: plain ? "/prices" : undefined,
  title: pick(lang)("Asking prices by locality", "इलाके के अनुसार माँगी गई कीमतें"),
  description: pick(lang)(
    "Asking prices for each square foot, locality by locality. These are not sale prices.",
    "हर इलाके की प्रति वर्ग फुट माँगी गई कीमत। यह असली बिक्री की कीमत नहीं है।",
  ),
  index: plain,
});

export function PricesView({
  lang,
  asked: { intent, type, page },
  prices,
}: {
  lang: Language;
  asked: Asked;
  prices: Prices | null;
}) {
  const t = pick(lang);
  const top = Math.max(1, ...(prices?.items.map((row) => row.high ?? 0) ?? []));
  type Row = Prices["items"][number];
  const nameOf = (row: Row) => (lang === "hi" && row.nameHi) || row.nameEn;
  const enough = (row: Row) => row.low !== null && row.middle !== null && row.high !== null;
  const known = prices?.items.filter(enough) ?? [];
  const few = prices?.items.filter((row) => !enough(row)) ?? [];
  // The paise of a rent for each foot matter, those of a sale price do not.
  const step = intent === "rent" ? 1 : 100;
  const rate = (paise: number) => money(Math.round(paise / step) * step, lang, true);
  const percent = (value: number) => `${(value / top) * 100}%`;
  const monthly = intent === "rent" ? t(" a month", ", हर महीने") : "";
  const link = (toIntent: string, toType: string, label: string) => (
    <a
      key={label}
      aria-current={toIntent === intent && toType === type ? "page" : undefined}
      href={`/${lang}/prices?intent=${toIntent}&type=${toType}`}
    >
      {label}
    </a>
  );
  return (
    <div className={ui.parts}>
      <h1>{t("Asking prices by locality", "इलाके के अनुसार माँगी गई कीमतें")}</h1>
      <p className={ui.lead}>
        {t(
          "These are asking prices per square foot from offers on this site. They are not registered sale prices and not a valuation.",
          "ये इस साइट के प्रस्तावों में प्रति वर्ग फुट माँगी गई कीमतें हैं। ये रजिस्ट्री की कीमतें नहीं हैं और न ही मूल्यांकन हैं।",
        )}
      </p>
      <nav className={`${ui.tabs} ${styles.filters}`} aria-label={t("Sale or rent", "बिक्री या किराया")}>
        {link("sale", type, t("For sale", "बिक्री"))}
        {link("rent", type, t("For rent", "किराया"))}
      </nav>
      <nav className={`${ui.tabs} ${styles.types}`} aria-label={t("Type", "प्रकार")}>
        {TYPES.map((value) => link(intent, value, typeName(lang, value)))}
      </nav>
      <section className={ui.section}>
        {!prices ? (
          <p>{t("Prices could not be loaded. Please try again.", "कीमतें लोड नहीं हो सकीं। कृपया फिर कोशिश करें।")}</p>
        ) : !prices.items.length ? (
          <p>{t("No offers match this choice yet.", "इस चुनाव के लिए अभी कोई प्रस्ताव नहीं है।")}</p>
        ) : (
          <>
            <ul className={ui.items}>
              {known.map((row) => (
                <li key={row.id}>
                  <div className={`${ui.row} ${ui.between}`}>
                    <a href={`/${lang}/locality/${row.id}`}>
                      <strong>{nameOf(row)}</strong>
                    </a>
                    <span className={ui.help}>
                      {t(`${row.records} ${row.records === 1 ? "property" : "properties"}`, `${row.records} संपत्ति`)}
                    </span>
                  </div>
                  <div className={styles.track} aria-hidden="true">
                    <span
                      className={styles.range}
                      style={{ left: percent(row.low!), width: percent(row.high! - row.low!) }}
                    />
                    <span className={styles.middle} style={{ left: percent(row.middle!) }} />
                  </div>
                  <p className={styles.values}>
                    <span>
                      {t("Low", "कम")} {rate(row.low!)}
                    </span>
                    <strong>
                      {t("Middle", "बीच")} {rate(row.middle!)}
                    </strong>
                    <span>
                      {t("High", "अधिक")} {rate(row.high!)}
                    </span>
                  </p>
                </li>
              ))}
            </ul>
            {few.length > 0 && (
              <>
                <h2 style={{ fontSize: "1.125rem" }}>{t("Not enough properties yet", "अभी पर्याप्त संपत्तियाँ नहीं हैं")}</h2>
                <ul className={ui.links}>
                  {few.map((row) => (
                    <li key={row.id}>
                      <a href={`/${lang}/locality/${row.id}`}>
                        {nameOf(row)}{" "}
                        <span>
                          {row.records}
                          <span className={ui.hidden}> {t("properties", "संपत्ति")}</span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
        {prices && (
          <p className={ui.help}>
            {t(
              `Per square foot${monthly}. Low and high are the 25th and 75th percentiles. Figures need at least ${prices.minimum} different properties.`,
              `प्रति वर्ग फुट${monthly}। कम और अधिक 25वें और 75वें प्रतिशतक हैं। आँकड़ों के लिए कम से कम ${prices.minimum} अलग संपत्तियाँ चाहिए।`,
            )}
          </p>
        )}
      </section>
      <RegisteredPrices lang={lang} rows={prices?.registered ?? []} places />
      {(page > 1 || prices?.moreRegistered) && (
        <nav className={ui.row} aria-label={t("Pages of registered prices", "रजिस्ट्री की कीमतों के पेज")}>
          {page > 1 && (
            <a href={`/${lang}/prices?intent=${intent}&type=${type}&page=${page - 1}`}>
              {t("Earlier places", "पहले के इलाके")}
            </a>
          )}
          {prices?.moreRegistered && (
            <a href={`/${lang}/prices?intent=${intent}&type=${type}&page=${page + 1}`}>{t("More places", "और इलाके")}</a>
          )}
        </nav>
      )}
    </div>
  );
}
