import { Icon } from "@/components/icon";
import ui from "@/components/ui.module.css";
import { money } from "@/lib/format";
import type { About } from "@/lib/page-data";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";

export interface Features {
  advertising: boolean;
  payments: boolean;
  advertPrices: { viewPaise: number; clickPaise: number };
}

export const about = (lang: Language): About => ({
  lang,
  path: "/advertise",
  title: pick(lang)("Advertise your business", "अपने व्यवसाय का विज्ञापन दें"),
  description: pick(lang)(
    "How a local business puts an advert on this site: register, choose the places, send it, and it runs once we approve it.",
    "स्थानीय व्यवसाय इस साइट पर विज्ञापन कैसे दे: व्यवसाय जोड़ें, जगह चुनें, भेजें, और हमारी मंज़ूरी के बाद वह चलता है।",
  ),
});

export function AdvertiseView({ lang, features }: { lang: Language; features: Features | null }) {
  const t = pick(lang);
  const steps = [
    [
      t("Tell us about your business", "अपने व्यवसाय के बारे में बताएँ"),
      t(
        "Its name, what it offers, and a website or a public phone number.",
        "नाम, आप क्या देते हैं, और वेबसाइट या सार्वजनिक फ़ोन नंबर।",
      ),
    ],
    [
      t("Make the advert", "विज्ञापन बनाएँ"),
      t(
        "A headline, one sentence, and a picture or a short video. Choose the places, the days and the most you want to spend.",
        "शीर्षक, एक वाक्य, और तस्वीर या छोटा वीडियो। जगहें, दिन और ज़्यादा से ज़्यादा खर्च चुनें।",
      ),
    ],
    features?.payments
      ? [
          t("Pay the budget", "बजट का भुगतान करें"),
          t("What is not used goes back to you.", "जो खर्च नहीं होता, वह आपको लौटता है।"),
        ]
      : [
          t("Send it to us", "हमें भेजें"),
          t("We agree with you on how to pay before it runs.", "चलने से पहले हम आपसे भुगतान तय करते हैं।"),
        ],
    [
      t("We look at it, then it runs", "हम देखते हैं, फिर वह चलता है"),
      t(
        "A person approves the business and each advert. You see views and clicks, and can pause or end it at any time.",
        "एक व्यक्ति व्यवसाय और हर विज्ञापन को मंज़ूरी देता है। आप देखना और क्लिक देख सकते हैं, और कभी भी रोक या समाप्त कर सकते हैं।",
      ),
    ],
  ] as [string, string][];
  return (
    <div className={ui.parts}>
      <h1>{t("Advertise your business", "अपने व्यवसाय का विज्ञापन दें")}</h1>
      <p className={ui.lead}>
        {t(
          "For painters, movers, interiors and other services for the home. Your advert shows to people who look at property near the places you choose.",
          "पेंटर, सामान ले जाने वाले, इंटीरियर और घर की दूसरी सेवाओं के लिए। आपका विज्ञापन उन्हें दिखता है जो आपकी चुनी जगहों के पास संपत्ति देख रहे हैं।",
        )}
      </p>
      {features?.advertising ? (
        <a className={ui.button} href={`/${lang}/account/business`} style={{ marginTop: 24 }}>
          {t("Start an advert", "विज्ञापन शुरू करें")}
          <Icon name="arrow-right" />
        </a>
      ) : (
        <p className={ui.note} style={{ marginTop: 24 }}>
          {features
            ? t("Adverts are not open yet.", "विज्ञापन अभी शुरू नहीं हुए हैं।")
            : t("This cannot be shown now. Try again in a minute.", "यह अभी नहीं दिख सकता। एक मिनट बाद फिर कोशिश करें।")}
        </p>
      )}
      <section className={ui.section}>
        <h2>{t("How it works", "यह कैसे होता है")}</h2>
        <ol className={ui.points}>
          {steps.map(([name, text]) => (
            <li key={name}>
              <strong>{name}</strong>
              <br />
              {text}
            </li>
          ))}
        </ol>
      </section>
      {features && (
        <section className={ui.section}>
          <h2>{t("What it costs", "कीमत")}</h2>
          <dl className={ui.facts}>
            <div>
              <dt>{t("A person sees it", "एक व्यक्ति देखे")}</dt>
              <dd>{money(features.advertPrices.viewPaise, lang, true)}</dd>
            </div>
            <div>
              <dt>{t("A person opens it", "एक व्यक्ति खोले")}</dt>
              <dd>{money(features.advertPrices.clickPaise, lang, true)}</dd>
            </div>
          </dl>
          <p className={ui.help}>
            {t(
              "Each person counts once a day. You choose what you pay for: views, clicks or both.",
              "हर व्यक्ति दिन में एक बार गिना जाता है। आप चुनते हैं कि किसके पैसे देंगे: देखना, खोलना या दोनों।",
            )}
          </p>
        </section>
      )}
      <section className={ui.section}>
        <h2>{t("Not accepted", "स्वीकार नहीं")}</h2>
        <p>
          {t(
            "Anyone who offers property or finds buyers, lawyers, loans, alcohol, tobacco, gambling and medicine.",
            "संपत्ति बेचने या खरीदार ढूँढने वाले, वकील, कर्ज़, शराब, तंबाकू, जुआ और दवाएँ।",
          )}
        </p>
      </section>
    </div>
  );
}
