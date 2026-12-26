import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import ui from "@/components/ui.module.css";
import { month } from "@/lib/format";
import { pageData } from "@/lib/page-data";
import { loadOrNull } from "@/lib/server-api";
import { isLanguage } from "@/lib/site";
import { type Pick, pick } from "@/lib/text";

export async function generateMetadata({ params }: PageProps<"/[lang]/trust">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? pageData({ lang, path: "/trust", title: pick(lang)("Trust report", "भरोसा रिपोर्ट") }) : {};
}

interface Report {
  month: string;
  figures: Record<string, number | null>;
  method: string;
}

/** Each figure with its name and what it counts. */
const figuresOf = (t: Pick): [key: string, name: string, meaning: string][] => [
  [
    "offersPublished",
    t("Offers published", "सार्वजनिक हुए प्रस्ताव"),
    t("Offers that became public in the month.", "इस महीने जो प्रस्ताव सबको दिखने लगे।"),
  ],
  [
    "checksFailed",
    t("Checks not passed", "सही नहीं रही जाँचें"),
    t("Identity or right-to-offer checks that did not pass.", "पहचान या अधिकार की जाँचें जो सही नहीं रहीं।"),
  ],
  [
    "duplicatesMerged",
    t("Duplicates joined", "मिलाई गई दोहरी संपत्तियाँ"),
    t("Properties listed twice and joined into one.", "दो बार सूची में आई संपत्तियाँ, जिन्हें एक किया गया।"),
  ],
  [
    "offersRemoved",
    t("Offers removed by staff", "कर्मचारियों ने हटाए"),
    t("Offers our staff took down, one by one.", "प्रस्ताव जिन्हें हमारे कर्मचारियों ने एक-एक करके हटाया।"),
  ],
  [
    "offersRemovedByBan",
    t("Offers removed with a ban", "रोक के साथ हटे प्रस्ताव"),
    t("Offers that went because their seller was banned.", "प्रस्ताव जो विक्रेता पर रोक लगने से हटे।"),
  ],
  [
    "accountsBanned",
    t("Accounts banned", "रोके गए खाते"),
    t("Bans that two of our staff agreed on.", "रोक जिन पर हमारे दो लोग सहमत हुए।"),
  ],
  [
    "reports",
    t("Reports received", "मिली शिकायतें"),
    t("Reports sent to us. Appeals are not counted here.", "हमें भेजी गई शिकायतें। अपीलें इसमें नहीं गिनी जातीं।"),
  ],
  [
    "reportsUpheld",
    t("Reports we agreed with", "सही पाई गई शिकायतें"),
    t("Reports decided in the month in favour of the reporter.", "इस महीने शिकायत करने वाले के पक्ष में हुए फ़ैसले।"),
  ],
  [
    "reportsLate",
    t("Reports decided late", "देर से निपटी शिकायतें"),
    t(
      "Reports of the month that were not decided by their deadline.",
      "इस महीने की शिकायतें जिनका फ़ैसला अंतिम तारीख तक नहीं हुआ।",
    ),
  ],
  ["appeals", t("Appeals", "अपीलें"), t("Requests for a second look at a decision.", "किसी फ़ैसले को दोबारा देखने के अनुरोध।")],
  [
    "appealsChanged",
    t("Decisions changed on appeal", "अपील पर बदले फ़ैसले"),
    t("Appeals where the second reviewer changed the decision.", "अपीलें जिनमें दूसरे जाँचकर्ता ने फ़ैसला बदला।"),
  ],
  [
    "fakeListingRate",
    t("Fake listings per 100 offers", "हर 100 प्रस्ताव पर नकली सूचियाँ"),
    t(
      "Reports of a fake listing that we agreed with, for every 100 offers public in the month.",
      "इस महीने सार्वजनिक रहे हर 100 प्रस्तावों पर नकली सूची की सही पाई गई शिकायतें।",
    ),
  ],
  [
    "medianHoursToFirstAnswer",
    t("Middle time to first answer, hours", "पहले जवाब का बीच का समय, घंटे"),
    t(
      "Half of the reports were answered faster than this, half slower.",
      "आधी शिकायतों का जवाब इससे जल्दी मिला, आधी का देर से।",
    ),
  ],
  [
    "medianHoursToDecide",
    t("Middle time to decide, hours", "फ़ैसले का बीच का समय, घंटे"),
    t(
      "Half of the reports were decided faster than this, half slower.",
      "आधी शिकायतों का फ़ैसला इससे जल्दी हुआ, आधी का देर से।",
    ),
  ],
  [
    "medianHoursToRefund",
    t("Middle time to refund, hours", "पैसे लौटाने का बीच का समय, घंटे"),
    t("From asking for a refund until the money went back.", "रिफ़ंड माँगने से पैसे लौटने तक का समय।"),
  ],
];

export default async function Trust({ params }: PageProps<"/[lang]/trust">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const t = pick(lang);
  const reply = await loadOrNull<{ items: Report[]; running: Report | null }>("/trust-report", lang);
  const figures = figuresOf(t);
  const values = (report: Report) => (
    <dl className={ui.facts}>
      {figures.map(([key, name]) => (
        <div key={key}>
          <dt>{name}</dt>
          {/* Older months were published before some figures were counted. */}
          <dd>
            {key in report.figures ? (report.figures[key] ?? t("None", "कोई नहीं")) : t("Not counted", "नहीं गिना")}
          </dd>
        </div>
      ))}
    </dl>
  );
  return (
    <Page lang={lang} path="/trust">
      <h1>{t("Trust report", "भरोसा रिपोर्ट")}</h1>
      <p className={ui.lead}>
        {t(
          "Every month we publish what we checked, removed and decided, including poor results.",
          "हर महीने हम बताते हैं कि क्या जाँचा, हटाया और तय किया, खराब नतीजे भी।",
        )}
      </p>
      {reply?.running && (
        <section className={ui.section}>
          <h2>
            {month(reply.running.month, lang)}, {t("so far", "अब तक")}
          </h2>
          {values(reply.running)}
          <p className={ui.help}>
            {t(
              "This month has not ended. The figures are counted again every hour and can still change.",
              "यह महीना अभी पूरा नहीं हुआ। आँकड़े हर घंटे फिर गिने जाते हैं और बदल सकते हैं।",
            )}
          </p>
        </section>
      )}
      {reply?.items.length ? (
        reply.items.map((report) => (
          <section key={report.month} className={ui.section}>
            <h2>{month(report.month, lang)}</h2>
            {values(report)}
            <p className={ui.help}>
              {t(
                report.method,
                "अगले महीने के पहले दिन सीधे डेटाबेस से गिना गया। समय घंटों में बीच का मान है। खराब नतीजों समेत कुछ भी छोड़ा नहीं गया।",
              )}
            </p>
          </section>
        ))
      ) : (
        <p className={ui.section}>
          {t("The first report appears after the first full month.", "पहली रिपोर्ट पहला पूरा महीना होने पर आएगी।")}
        </p>
      )}
      <section className={ui.section}>
        <h2>{t("What each number means", "हर आँकड़े का मतलब")}</h2>
        <dl className={ui.stack}>
          {figures.map(([key, name, meaning]) => (
            <div key={key}>
              <dt>
                <strong>{name}</strong>
              </dt>
              <dd>{meaning}</dd>
            </div>
          ))}
        </dl>
      </section>
    </Page>
  );
}
