import type { ReactNode } from "react";
import { Icon, typeIcon } from "@/components/icon";
import type { IconName } from "@/components/icon-names";
import { Nothing } from "@/components/nothing";
import { type Registered, RegisteredPrices } from "@/components/registered-prices";
import ui from "@/components/ui.module.css";
import { money } from "@/lib/format";
import type { About } from "@/lib/page-data";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import styles from "./prices.module.css";

const TYPES = ["flat", "home", "plot", "farmland", "commercial_unit", "building"];

export interface Prices {
  registered?: Registered[];
  moreRegistered?: boolean;
  items: {
    id: string;
    nameEn: string;
    nameHi: string | null;
    records: number;
    low: number;
    middle: number;
    high: number;
  }[];
}

export function askedOf(query: Record<string, string | string[] | undefined>) {
  const intent = query.intent === "rent" ? "rent" : "sale";
  const type = TYPES.find((value) => value === query.type) ?? "flat";
  const page = /^[1-9]\d{0,2}$/.test(String(query.page)) ? Number(query.page) : 1;
  const district = typeof query.district === "string" ? query.district : undefined;
  return { intent, type, page, district };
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
  district,
  children,
}: {
  lang: Language;
  asked: Asked;
  prices: Prices | null;
  district?: { id: string; nameEn: string; nameHi: string | null } | undefined;
  /** The choice of the place. */
  children?: ReactNode;
}) {
  const t = pick(lang);
  const rows = prices?.items ?? [];
  const nameOf = (row: Prices["items"][number]) => (lang === "hi" && row.nameHi) || row.nameEn;
  // One scale for all places, so that the lines can be compared.
  const [least, most] = [Math.min(...rows.map(({ low }) => low)), Math.max(...rows.map(({ high }) => high))];
  const room = (most - least) * 0.08 || most * 0.1;
  const percent = (value: number) => ((value - least + room) / (most - least + 2 * room)) * 100;
  // The paise of a rent for each foot matter, those of a sale price do not.
  const step = intent === "rent" ? 1 : 100;
  const rate = (paise: number) => money(Math.round(paise / step) * step, lang, true);
  const monthly = intent === "rent" ? t(" a month", ", हर महीने") : "";
  const here = district ? (lang === "hi" && district.nameHi) || district.nameEn : "";
  const at = district ? `&district=${district.id}` : "";
  const link = (choice: "intent" | "type", value: string, label: string, icon: IconName) => (
    <a
      key={value}
      aria-current={(choice === "intent" ? intent : type) === value ? "page" : undefined}
      href={`/${lang}/prices?intent=${choice === "intent" ? value : intent}&type=${choice === "type" ? value : type}${at}`}
      data-price-choice={`${choice}=${value}`}
    >
      <Icon name={icon} />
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
      <div className={styles.choose}>
        {children}
        <nav className={styles.toggle} aria-label={t("Sale or rent", "बिक्री या किराया")}>
          {link("intent", "sale", t("For sale", "बिक्री"), "house")}
          {link("intent", "rent", t("For rent", "किराया"), "key")}
        </nav>
      </div>
      <nav className={`${ui.tabs} ${styles.types}`} aria-label={t("Type", "प्रकार")}>
        {TYPES.map((value) => link("type", value, typeName(lang, value), typeIcon(value)))}
      </nav>
      <div className={`${ui.parts} ${styles.results}`} data-prices="">
        <section className={styles.section} data-wide="" aria-label={t("Prices", "कीमतें")}>
          {here && (
            <h2>
              {t(`${here} district`, `${here} ज़िला`)}
              {rows.length > 0 && (
                <small>{t(`${rows.length} ${rows.length === 1 ? "place" : "places"}`, `${rows.length} इलाके`)}</small>
              )}
            </h2>
          )}
          {!prices ? (
            <p>{t("Prices could not be loaded. Please try again.", "कीमतें लोड नहीं हो सकीं। कृपया फिर कोशिश करें।")}</p>
          ) : !rows.length ? (
            <Nothing>
              <p>
                {here
                  ? t(
                      `Nothing like this is listed in ${here} yet. Try another type or district.`,
                      `${here} में अभी ऐसा कुछ नहीं है। दूसरा प्रकार या ज़िला चुनें।`,
                    )
                  : t("No offers match this choice yet.", "इस चुनाव के लिए अभी कोई प्रस्ताव नहीं है।")}
              </p>
            </Nothing>
          ) : (
            <>
              <p className={styles.how}>
                {t(
                  `Price per square foot${monthly}. The dark mark is the usual price. The coloured part runs from the low to the high price, where half of the properties are.`,
                  `प्रति वर्ग फुट की कीमत${monthly}। गहरा निशान आम कीमत है। रंगीन हिस्सा कम से अधिक कीमत तक जाता है, जहाँ आधी संपत्तियाँ हैं।`,
                )}
              </p>
              <ul className={styles.places} data-beside="">
                {rows.map((row) => (
                  <li key={row.id}>
                    <div className={styles.name}>
                      <a href={`/${lang}/locality/${row.id}`}>{nameOf(row)}</a>
                      <span>
                        {t(`${row.records} ${row.records === 1 ? "property" : "properties"}`, `${row.records} संपत्ति`)}
                      </span>
                    </div>
                    <div className={styles.track} aria-hidden="true">
                      <span
                        className={styles.range}
                        style={{ left: `${percent(row.low)}%`, width: `${percent(row.high) - percent(row.low)}%` }}
                      />
                      <span className={styles.middle} style={{ left: `${percent(row.middle)}%` }} />
                    </div>
                    <div className={styles.values}>
                      <span>
                        {t("Low", "कम")} {rate(row.low)}
                      </span>
                      <strong>
                        {t("Usual", "आम")} {rate(row.middle)}
                      </strong>
                      <span>
                        {t("High", "अधिक")} {rate(row.high)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
        <RegisteredPrices lang={lang} rows={prices?.registered ?? []} places />
        {(page > 1 || prices?.moreRegistered) && (
          <nav className={ui.row} aria-label={t("Pages of registered prices", "रजिस्ट्री की कीमतों के पेज")}>
            {page > 1 && (
              <a href={`/${lang}/prices?intent=${intent}&type=${type}&page=${page - 1}${at}`}>
                {t("Earlier places", "पहले के इलाके")}
              </a>
            )}
            {prices?.moreRegistered && (
              <a href={`/${lang}/prices?intent=${intent}&type=${type}&page=${page + 1}${at}`}>
                {t("More places", "और इलाके")}
              </a>
            )}
          </nav>
        )}
      </div>
    </div>
  );
}
