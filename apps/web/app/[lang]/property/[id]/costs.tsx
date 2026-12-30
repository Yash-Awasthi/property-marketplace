import ui from "@/components/ui.module.css";
import { isBusiness } from "@/lib/commercial";
import { day, money } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import styles from "./property.module.css";
import type { PageData, ShownSeller } from "./shown";

interface Line {
  name: string;
  /** Null: the seller, or the state's rules, did not say. */
  paise: number | null;
  to: string;
  unknown?: string;
}

const sum = (lines: Line[]) => lines.reduce((total, line) => total + (line.paise ?? 0), 0);

export function Costs({
  seller,
  lang,
  property,
  open,
}: {
  seller: ShownSeller;
  lang: Language;
  property: PageData;
  open: boolean;
}) {
  const t = pick(lang);
  const rent = seller.intent === "rent";
  const price = seller.pricePaise;
  const notGiven = t("Not given", "नहीं बताया");

  const brokerage: Line = {
    name:
      seller.brokeragePaise === 0
        ? t("No brokerage, says the seller", "विक्रेता के अनुसार ब्रोकरेज नहीं")
        : t("Brokerage", "ब्रोकरेज"),
    paise: seller.brokeragePaise,
    to:
      seller.role === "broker"
        ? t(`To ${seller.name}, the broker`, `ब्रोकर ${seller.name} को`)
        : t("To a broker. Ask who it is.", "किसी ब्रोकर को। पूछें कि किसे।"),
  };
  const maintenance: Line = {
    name: t("Maintenance a month", "रखरखाव प्रति माह"),
    paise: seller.maintenancePaise,
    to: t("To the society or the owner", "सोसाइटी या मालिक को"),
  };

  const { stampDutyPercent: stamp = null, registrationPercent: registration = null } = property.rules ?? {};
  const share = (percent: number | null | undefined) =>
    price === null || percent === null || percent === undefined ? null : Math.round((price * percent) / 100);
  const notKnown = t("Not known here. Ask at the registry.", "यहाँ पता नहीं। रजिस्ट्री कार्यालय में पूछें।");

  const lines: Line[] = rent
    ? [
        { name: t("First month", "पहला महीना"), paise: price, to: t("To the owner", "मालिक को") },
        { name: t("Deposit", "जमा राशि"), paise: seller.depositPaise, to: t("To the owner", "मालिक को") },
        maintenance,
        brokerage,
      ]
    : [
        { name: t("Price", "कीमत"), paise: price, to: t("To the seller", "विक्रेता को") },
        {
          name: stamp
            ? t(
                `Stamp duty ${stamp.standard}% (${stamp.women}% for women)`,
                `स्टांप शुल्क ${stamp.standard}% (महिलाओं के लिए ${stamp.women}%)`,
              )
            : t("Stamp duty", "स्टांप शुल्क"),
          paise: share(stamp?.standard),
          to: t("To the state government", "राज्य सरकार को"),
          unknown: notKnown,
        },
        {
          name:
            registration === null
              ? t("Registration fee", "पंजीयन शुल्क")
              : t(`Registration fee ${registration}%`, `पंजीयन शुल्क ${registration}%`),
          paise: share(registration),
          to: t("To the registry office", "रजिस्ट्री कार्यालय को"),
          unknown: notKnown,
        },
        brokerage,
      ];
  const unknown = lines.some((line) => line.paise === null);
  const total = sum(lines);
  // A total that leaves something out must never be rounded up.
  const about = (unknown ? Math.floor : Math.round)(total / 1e6) * 1e6;
  const shown = !rent && seller.maintenancePaise !== null ? [...lines, maintenance] : lines;

  return (
    <div className={styles.terms}>
      <p className={styles.amount}>
        {price === null ? notGiven : money(price, lang, true)}
        {rent && <span>{t(" a month", " प्रति माह")}</span>}
      </p>
      <p>
        {t("Brokerage you pay:", "आपको देनी ब्रोकरेज:")}{" "}
        {seller.brokeragePaise === null
          ? t("not stated, ask first", "नहीं बताई, पहले पूछें")
          : seller.brokeragePaise === 0
            ? t("none", "कुछ नहीं")
            : money(seller.brokeragePaise, lang, true)}
      </p>
      <details open={open}>
        <summary>
          {price === null
            ? t("All costs", "सारे खर्च")
            : rent
              ? `${unknown ? t("To move in, at least:", "शुरू में कम से कम:") : t("To move in:", "शुरू में देना होगा:")} ${money(total, lang, true)}`
              : `${unknown ? t("All costs: at least", "कुल खर्च: कम से कम") : t("With taxes and brokerage, about", "टैक्स और ब्रोकरेज सहित लगभग")} ${money(about, lang)}`}
        </summary>
        <dl>
          {shown.map((line) => (
            <Term
              key={line.name}
              name={line.name}
              to={line.paise === 0 ? undefined : line.to}
              value={
                line.paise === null
                  ? (line.unknown ?? notGiven)
                  : line.paise === 0
                    ? t("None", "कुछ नहीं")
                    : money(line.paise, lang, true)
              }
            />
          ))}
          {rent && seller.availableFrom && (
            <Term name={t("Available from", "कब से")} value={day(seller.availableFrom, lang)} />
          )}
          {rent && (
            <Term
              name={t("Notice period", "नोटिस")}
              value={
                seller.noticePeriodDays === null
                  ? notGiven
                  : t(`${seller.noticePeriodDays} days`, `${seller.noticePeriodDays} दिन`)
              }
            />
          )}
          {rent && isBusiness(property.type) && (
            <>
              <Term
                name={t("Lock-in period", "लॉक-इन अवधि")}
                value={
                  seller.lockInMonths === null
                    ? notGiven
                    : t(`${seller.lockInMonths} months`, `${seller.lockInMonths} महीने`)
                }
              />
              <Term
                name={t("Rent increase each year", "हर साल किराया बढ़ोतरी")}
                value={seller.yearlyIncreasePercent === null ? notGiven : `${seller.yearlyIncreasePercent}%`}
              />
            </>
          )}
        </dl>
        {shown.some((line) => line.paise === null && !line.unknown) && (
          <p className={ui.help}>
            {t(
              "Not given means the seller has not said. It does not mean there is nothing to pay. Ask before you pay.",
              "नहीं बताया का मतलब है कि विक्रेता ने नहीं लिखा। इसका मतलब यह नहीं कि कुछ नहीं देना होगा। पैसे देने से पहले पूछें।",
            )}
          </p>
        )}
        <p className={ui.help}>
          {rent
            ? t(
                "The cost of the rent agreement and bills for power and water are not included.",
                "किरायानामे का खर्च और बिजली-पानी के बिल इसमें शामिल नहीं हैं।",
              )
            : t(
                "An estimate. Check the current rates at the registry. Loan, lawyer and society transfer charges are not included.",
                "यह अनुमान है। मौजूदा दरें रजिस्ट्री कार्यालय से जाँचें। लोन, वकील और सोसाइटी ट्रांसफ़र के खर्च इसमें शामिल नहीं हैं।",
              )}
        </p>
      </details>
      <p className={ui.help}>
        {t(`Updated ${day(seller.updatedAt, lang)}`, `बदला गया ${day(seller.updatedAt, lang)}`)}
      </p>
    </div>
  );
}

function Term({ name, value, to }: { name: string; value: string; to?: string }) {
  return (
    <div>
      <dt>
        {name}
        {to && <small>{to}</small>}
      </dt>
      <dd>{value}</dd>
    </div>
  );
}
