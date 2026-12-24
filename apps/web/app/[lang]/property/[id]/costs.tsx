import ui from "@/components/ui.module.css";
import { day, money } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { Property, Seller } from "@/lib/types";
import styles from "./property.module.css";

export function Costs({ seller, lang, property }: { seller: Seller; lang: Language; property: Property }) {
  const t = pick(lang);
  const rent = seller.intent === "rent";
  const { stampDutyPercent, registrationPercent } = property.rules ?? {};
  const moveIn =
    seller.pricePaise + (seller.depositPaise ?? 0) + (seller.maintenancePaise ?? 0) + (seller.brokeragePaise ?? 0);
  const taxes =
    stampDutyPercent && registrationPercent
      ? (seller.pricePaise * (stampDutyPercent.standard + registrationPercent)) / 100
      : null;
  return (
    <div className={styles.terms}>
      <p className={styles.amount}>
        {money(seller.pricePaise, lang, true)}
        {rent && <span>{t(" a month", " प्रति माह")}</span>}
      </p>
      {rent ? (
        <details>
          <summary>
            {t("To move in:", "शुरू में देना होगा:")} {money(moveIn, lang, true)}
          </summary>
          <dl>
            <Term name={t("First month", "पहला महीना")} value={money(seller.pricePaise, lang, true)} />
            <Term name={t("Deposit", "जमा राशि")} value={money(seller.depositPaise ?? 0, lang, true)} />
            <Term
              name={t("Maintenance a month", "रखरखाव प्रति माह")}
              value={money(seller.maintenancePaise ?? 0, lang, true)}
            />
            <Term name={t("Brokerage", "ब्रोकरेज")} value={money(seller.brokeragePaise ?? 0, lang, true)} />
            {seller.availableFrom && (
              <Term name={t("Available from", "कब से")} value={day(seller.availableFrom, lang)} />
            )}
            <Term
              name={t("Notice period", "नोटिस")}
              value={t(`${seller.noticePeriodDays} days`, `${seller.noticePeriodDays} दिन`)}
            />
          </dl>
        </details>
      ) : (
        taxes !== null && (
          <details>
            <summary>
              {t("With taxes, about", "टैक्स सहित लगभग")}{" "}
              {money(Math.round((seller.pricePaise + taxes) / 1e6) * 1e6, lang)}
            </summary>
            <p>
              {t(
                `Estimate: stamp duty ${stampDutyPercent!.standard}% (${stampDutyPercent!.women}% for women) and registration ${registrationPercent}%. Check the current rate at the registry.`,
                `अनुमान: स्टांप शुल्क ${stampDutyPercent!.standard}% (महिलाओं के लिए ${stampDutyPercent!.women}%) और पंजीयन ${registrationPercent}%। मौजूदा दर रजिस्ट्री कार्यालय से जाँचें।`,
              )}
            </p>
          </details>
        )
      )}
      <p className={ui.help}>
        {t(`Updated ${day(seller.updatedAt, lang)}`, `बदला गया ${day(seller.updatedAt, lang)}`)}
      </p>
    </div>
  );
}

function Term({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  );
}
