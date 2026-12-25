import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { type Registered, RegisteredPrices } from "@/components/registered-prices";
import ui from "@/components/ui.module.css";
import { money } from "@/lib/format";
import { pageData } from "@/lib/page-data";
import { load } from "@/lib/server-api";
import { isLanguage } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import styles from "./prices.module.css";

const TYPES = ["flat", "home", "plot", "farmland", "commercial_unit", "building"];

interface Prices {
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

export async function generateMetadata({ params, searchParams }: PageProps<"/[lang]/prices">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLanguage(lang)) return {};
  const plain = !Object.keys(await searchParams).length;
  return pageData({
    lang,
    path: plain ? "/prices" : undefined,
    title: pick(lang)("Asking prices by locality", "इलाके के अनुसार माँगी गई कीमतें"),
    description: pick(lang)(
      "Asking prices for each square foot, locality by locality. These are not sale prices.",
      "हर इलाके की प्रति वर्ग फुट माँगी गई कीमत। यह असली बिक्री की कीमत नहीं है।",
    ),
    index: plain,
  });
}

export default async function PricesPage({ params, searchParams }: PageProps<"/[lang]/prices">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const query = await searchParams;
  const intent = query.intent === "rent" ? "rent" : "sale";
  const type = TYPES.find((value) => value === query.type) ?? "flat";
  const page = /^[1-9]\d{0,2}$/.test(String(query.page)) ? Number(query.page) : 1;
  const prices = await load<Prices>(`/prices?intent=${intent}&type=${type}&page=${page}`, lang).catch(() => null);
  const t = pick(lang);
  const top = Math.max(1, ...(prices?.items.map((row) => row.high ?? 0) ?? []));
  const percent = (value: number) => `${(value / top) * 100}%`;
  const monthly = intent === "rent" ? t(" a month", ", हर महीने") : "";
  const link = (toIntent: string, toType: string, label: string) => (
    <a
      key={label}
      className={`${ui.button} ${ui.quiet}`}
      aria-current={toIntent === intent && toType === type ? "page" : undefined}
      href={`/${lang}/prices?intent=${toIntent}&type=${toType}`}
    >
      {label}
    </a>
  );
  return (
    <Page lang={lang} path="/prices">
      <h1>{t("Asking prices by locality", "इलाके के अनुसार माँगी गई कीमतें")}</h1>
      <p className={ui.lead}>
        {t(
          "These are asking prices per square foot from offers on this site. They are not registered sale prices and not a valuation.",
          "ये इस साइट के प्रस्तावों में प्रति वर्ग फुट माँगी गई कीमतें हैं। ये रजिस्ट्री की कीमतें नहीं हैं और न ही मूल्यांकन हैं।",
        )}
      </p>
      <nav className={`${ui.row} ${ui.section} ${styles.filters}`} aria-label={t("Sale or rent", "बिक्री या किराया")}>
        {link("sale", type, t("For sale", "बिक्री"))}
        {link("rent", type, t("For rent", "किराया"))}
      </nav>
      <nav className={`${ui.row} ${styles.filters} ${styles.types}`} aria-label={t("Type", "प्रकार")}>
        {TYPES.map((value) => link(intent, value, typeName(lang, value)))}
      </nav>
      <section className={ui.section}>
        {!prices ? (
          <p>{t("Prices could not be loaded. Please try again.", "कीमतें लोड नहीं हो सकीं। कृपया फिर कोशिश करें।")}</p>
        ) : !prices.items.length ? (
          <p>{t("No offers match this choice yet.", "इस चुनाव के लिए अभी कोई प्रस्ताव नहीं है।")}</p>
        ) : (
          <ul className={ui.items}>
            {prices.items.map((row) => (
              <li key={row.id}>
                <div className={`${ui.row} ${ui.between}`}>
                  <a href={`/${lang}/locality/${row.id}`}>{(lang === "hi" && row.nameHi) || row.nameEn}</a>
                  <span className={ui.help}>
                    {t(`${row.records} ${row.records === 1 ? "property" : "properties"}`, `${row.records} संपत्ति`)}
                  </span>
                </div>
                {row.low === null || row.middle === null || row.high === null ? (
                  <p className={ui.help}>{t("Not enough properties yet", "अभी पर्याप्त संपत्तियाँ नहीं हैं")}</p>
                ) : (
                  <>
                    <div className={styles.track} aria-hidden="true">
                      <span
                        className={styles.range}
                        style={{ left: percent(row.low), width: percent(row.high - row.low) }}
                      />
                      <span className={styles.middle} style={{ left: percent(row.middle) }} />
                    </div>
                    <p className={styles.values}>
                      <span>
                        {t("Low", "कम")} {money(row.low, lang, true)}
                      </span>
                      <strong>
                        {t("Middle", "बीच")} {money(row.middle, lang, true)}
                      </strong>
                      <span>
                        {t("High", "अधिक")} {money(row.high, lang, true)}
                      </span>
                    </p>
                  </>
                )}
              </li>
            ))}
          </ul>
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
    </Page>
  );
}
