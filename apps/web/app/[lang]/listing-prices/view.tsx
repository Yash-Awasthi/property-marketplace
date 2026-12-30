import ui from "@/components/ui.module.css";
import { day, money } from "@/lib/format";
import type { About } from "@/lib/page-data";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";

export interface Prices {
  start: string | null;
  days: number;
  graceDays: number;
  refundHours: number;
  taxPercent: number;
  items: {
    id: string;
    /** It begins on a day that is still to come. */
    later: boolean;
    activeFrom: string;
    activeTo: string | null;
    cityEn: string | null;
    cityHi: string | null;
    type: string | null;
    intent: "sale" | "rent" | null;
    fromPaise: number;
    toPaise: number | null;
    tiers: { from: number; paise: number }[];
    sponsoredPaise: number;
  }[];
}

/** From when or until when a price holds, where that is not simply now. */
export const priceDays = (lang: Language, item: Prices["items"][number]) =>
  [
    item.later && pick(lang)(`from ${day(item.activeFrom, lang)}`, `${day(item.activeFrom, lang)} से`),
    item.activeTo && pick(lang)(`until ${day(item.activeTo, lang)}`, `${day(item.activeTo, lang)} तक`),
  ]
    .filter(Boolean)
    .join(", ");

export const about = (lang: Language): About => ({
  lang,
  path: "/listing-prices",
  title: pick(lang)("What a listing costs", "लिस्टिंग का शुल्क"),
  description: pick(lang)(
    "The price of a listing for owners, brokers and builders, what is included and how money goes back.",
    "मालिक, ब्रोकर और बिल्डर के लिए लिस्टिंग की कीमत, उसमें क्या मिलता है और पैसे कैसे वापस होते हैं।",
  ),
});

export function ListingPrices({ lang, reply }: { lang: Language; reply: Prices | null }) {
  const t = pick(lang);
  const charged = reply?.start;
  const withTax = (paise: number) => money(Math.round(paise * (1 + (reply?.taxPercent ?? 0) / 100)), lang, true);
  return (
    <div className={ui.parts}>
      <h1>{t("What a listing costs", "लिस्टिंग का शुल्क")}</h1>
      <p className={ui.lead}>
        {!reply
          ? t(
              "The prices cannot be shown now. Try again in a minute.",
              "कीमतें अभी नहीं दिख सकतीं। एक मिनट बाद फिर कोशिश करें।",
            )
          : !charged
            ? t(
                "Listing is free now. We tell every seller at least 30 days before that changes.",
                "लिस्टिंग अभी मुफ़्त है। इसे बदलने से कम से कम 30 दिन पहले हम हर विक्रेता को बताएँगे।",
              )
            : new Date(charged) > new Date()
              ? t(
                  `Listing is free until ${day(charged, lang)}. After that these prices hold.`,
                  `${day(charged, lang)} तक लिस्टिंग मुफ़्त है। उसके बाद ये कीमतें लागू होंगी।`,
                )
              : t(
                  "Prices are for 30 days. You see the full sum before you pay.",
                  "कीमतें 30 दिन की हैं। भुगतान से पहले पूरी रकम दिखती है।",
                )}
      </p>
      <p>
        {t(
          "Buyers and tenants never pay to search, write or visit.",
          "खरीदार और किराएदार खोजने, लिखने या देखने जाने के पैसे कभी नहीं देते।",
        )}
      </p>
      {charged &&
        reply.items.map((item) => {
          const parts = [
            (lang === "hi" && item.cityHi) ||
              item.cityEn ||
              t("Every city without a price of its own", "हर शहर जिसकी अपनी कीमत नहीं है"),
            item.type && typeName(lang, item.type),
            item.intent && (item.intent === "sale" ? t("sale", "बिक्री") : t("rent", "किराया")),
            (item.fromPaise > 0 || item.toPaise !== null) &&
              (item.toPaise === null
                ? t(`from ${money(item.fromPaise, lang)}`, `${money(item.fromPaise, lang)} से`)
                : t(
                    `${money(item.fromPaise, lang)} to ${money(item.toPaise, lang)}`,
                    `${money(item.fromPaise, lang)} से ${money(item.toPaise, lang)}`,
                  )),
            priceDays(lang, item),
          ].filter(Boolean);
          const free = item.tiers[0]!.paise === 0;
          return (
            <section key={item.id} className={ui.section}>
              <h2>{parts.join(", ")}</h2>
              {free ? (
                <p>{t("Free", "मुफ़्त")}</p>
              ) : (
                <>
                  <table className={ui.table}>
                    <thead>
                      <tr>
                        <th scope="col">{t("Your listings", "आपकी लिस्टिंग")}</th>
                        <th scope="col">
                          {reply.taxPercent > 0
                            ? t(
                                `Each for 30 days, with ${reply.taxPercent}% GST`,
                                `हर एक, 30 दिन, ${reply.taxPercent}% GST के साथ`,
                              )
                            : t("Each for 30 days", "हर एक, 30 दिन")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {item.tiers.map((tier, at) => {
                        const next = item.tiers[at + 1];
                        const last = next && next.from - 1;
                        return (
                          <tr key={tier.from}>
                            <td>
                              {last === undefined
                                ? t(`From number ${tier.from}`, `${tier.from} नंबर से आगे`)
                                : last === tier.from
                                  ? t(`Number ${tier.from}`, `${tier.from} नंबर`)
                                  : t(`Number ${tier.from} to ${last}`, `${tier.from} से ${last} नंबर`)}
                            </td>
                            <td>{withTax(tier.paise)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <p>
                    {t(
                      `Sponsored, above the results: ${withTax(item.sponsoredPaise)} more.`,
                      `प्रायोजित, नतीजों के ऊपर: ${withTax(item.sponsoredPaise)} अतिरिक्त।`,
                    )}
                  </p>
                </>
              )}
            </section>
          );
        })}
      <section className={ui.section}>
        <h2>{t("How it works", "यह कैसे काम करता है")}</h2>
        <ul>
          <li>
            {t(
              "The days begin when the listing goes live, not when you pay.",
              "दिन लिस्टिंग दिखने पर शुरू होते हैं, भुगतान पर नहीं।",
            )}
          </li>
          <li>{t("If it is never shown, all the money goes back.", "अगर वह कभी नहीं दिखी, तो पूरा पैसा वापस होता है।")}</li>
          <li>
            {t(
              `Within ${reply?.refundHours ?? 48} hours of a payment you can end the place for a full refund, once for each property.`,
              `भुगतान के ${reply?.refundHours ?? 48} घंटे के अंदर आप जगह समाप्त करके पूरा पैसा वापस ले सकते हैं, हर संपत्ति के लिए एक बार।`,
            )}
          </li>
          <li>
            {t(
              "After a sale the place is free for your next listing.",
              "बिक्री के बाद वही जगह आपकी अगली लिस्टिंग के काम आती है।",
            )}
          </li>
          <li>
            {t(
              "While we hide a listing for a check, its days stand still.",
              "जाँच के लिए लिस्टिंग छिपी रहे, तो उसके दिन रुके रहते हैं।",
            )}
          </li>
          <li>
            {t(
              `After the last day it stays for ${reply?.graceDays ?? 3} days. Then it is hidden, not deleted, until you pay.`,
              `आखिरी दिन के बाद वह ${reply?.graceDays ?? 3} दिन और दिखती है। फिर भुगतान तक छिप जाती है, मिटती नहीं।`,
            )}
          </li>
          <li>{t("Nothing renews by itself.", "कुछ भी अपने आप रिन्यू नहीं होता।")}</li>
          <li>
            {t(
              "A payment changes no check, and no order below the sponsored places.",
              "भुगतान से न कोई जाँच बदलती है, न प्रायोजित जगहों के नीचे का क्रम।",
            )}
          </li>
        </ul>
        <p>
          <a href={`/${lang}/list`}>{t("List a property", "संपत्ति डालें")}</a>
        </p>
      </section>
    </div>
  );
}
