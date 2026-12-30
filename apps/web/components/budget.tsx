import { affordable } from "@/lib/calculators";
import { money } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import styles from "./budget.module.css";
import { Icon } from "./icon";
import ui from "./ui.module.css";

/** The example the page starts from: a loan at 8.5% for 20 years. */
const MONTHLY = 30_000;
const SAVINGS = 1_000_000;
const PRICE = affordable(MONTHLY, SAVINGS, 8.5, 20);

/** From a monthly payment to a price to search by. src/budget.ts does the sums; without it the tools page does. */
export function Budget({ lang }: { lang: Language }) {
  const t = pick(lang);
  return (
    <section className={styles.budget} id="budget">
      <form className={styles.grid} action={`/${lang}/search`} data-budget="" data-lang={lang}>
        <div>
          <h2>{t("Start from what you can pay a month", "हर महीने जो दे सकें, वहाँ से शुरू करें")}</h2>
          <p>
            {t(
              "Set a monthly payment and your own savings. We turn them into a price and search up to it.",
              "महीने की किस्त और अपनी बचत चुनें। हम उससे कीमत निकालकर वहीं तक खोजते हैं।",
            )}
          </p>
        </div>
        <div className={styles.sliders}>
          <label>
            <span>
              {t("Monthly payment", "महीने की किस्त")} <output data-shows="monthly">{money(MONTHLY * 100, lang)}</output>
            </span>
            <input type="range" data-part="monthly" min="5000" max="200000" step="1000" defaultValue={MONTHLY} />
          </label>
          <label>
            <span>
              {t("Your own savings", "अपनी बचत")} <output data-shows="savings">{money(SAVINGS * 100, lang)}</output>
            </span>
            <input type="range" data-part="savings" min="0" max="10000000" step="100000" defaultValue={SAVINGS} />
          </label>
          <div className={styles.terms}>
            <label>
              <span>{t("Interest a year", "सालाना ब्याज")}</span>
              <select data-part="rate" defaultValue="8.5">
                {["7.5", "8", "8.5", "9", "9.5", "10", "11"].map((rate) => (
                  <option key={rate} value={rate}>
                    {rate}%
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{t("Years", "साल")}</span>
              <select data-part="years" defaultValue="20">
                {["10", "15", "20", "25", "30"].map((years) => (
                  <option key={years} value={years}>
                    {years}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <div className={styles.answer}>
          <p>{t("Homes up to about", "लगभग इस कीमत तक के घर")}</p>
          <p className={styles.price} data-shows="price" aria-live="polite">
            {money(PRICE * 100, lang)}
          </p>
          <input type="hidden" name="intent" value="buy" />
          <input type="hidden" name="maxPrice" value={PRICE} />
          <button type="submit" className={ui.button}>
            {t("See these homes", "ये घर देखें")}
            <Icon name="arrow-right" />
          </button>
          <p className={ui.help}>
            {t(
              "An estimate, not a loan offer. Stamp duty and registration come on top.",
              "यह अनुमान है, लोन का प्रस्ताव नहीं। स्टांप शुल्क और पंजीयन अलग से लगता है।",
            )}
          </p>
        </div>
      </form>
    </section>
  );
}
