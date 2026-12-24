import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import ui from "@/components/ui.module.css";
import { month } from "@/lib/format";
import { loadOrNull } from "@/lib/server-api";
import { isLanguage } from "@/lib/site";
import { pick } from "@/lib/text";

export async function generateMetadata({ params }: PageProps<"/[lang]/trust">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? { title: pick(lang)("Trust report", "भरोसा रिपोर्ट") } : {};
}

export default async function Trust({ params }: PageProps<"/[lang]/trust">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const t = pick(lang);
  const reply = await loadOrNull<{
    items: { month: string; figures: Record<string, number | null>; method: string }[];
  }>("/trust-report", lang);
  const names: [string, string][] = [
    ["offersPublished", t("Offers published", "सार्वजनिक हुए प्रस्ताव")],
    ["checksFailed", t("Checks not passed", "सही नहीं रही जाँचें")],
    ["offersRemoved", t("Offers removed by staff", "कर्मचारियों ने हटाए")],
    ["duplicatesMerged", t("Duplicates joined", "मिलाई गई दोहरी संपत्तियाँ")],
    ["reports", t("Reports received", "मिली शिकायतें")],
    ["reportsUpheld", t("Reports we agreed with", "सही पाई गई शिकायतें")],
    ["reportsLate", t("Reports decided late", "देर से निपटी शिकायतें")],
    ["medianHoursToDecide", t("Middle time to decide, hours", "फ़ैसले का बीच का समय, घंटे")],
  ];
  return (
    <Page lang={lang} path="/trust">
      <h1>{t("Trust report", "भरोसा रिपोर्ट")}</h1>
      <p className={ui.lead}>
        {t(
          "Every month we publish what we checked, removed and decided, including poor results.",
          "हर महीने हम बताते हैं कि क्या जाँचा, हटाया और तय किया, खराब नतीजे भी।",
        )}
      </p>
      {reply?.items.length ? (
        reply.items.map((report) => (
          <section key={report.month} className={ui.section}>
            <h2>{month(report.month, lang)}</h2>
            <dl className={ui.facts}>
              {names.map(([key, name]) => (
                <div key={key}>
                  <dt>{name}</dt>
                  <dd>{report.figures[key] ?? t("None", "कोई नहीं")}</dd>
                </div>
              ))}
            </dl>
            <p className={ui.help}>
              {t(
                report.method,
                "महीना पूरा होने पर सीधे डेटाबेस से गिना गया। समय घंटों में बीच का मान है। खराब नतीजों समेत कुछ भी छोड़ा नहीं गया।",
              )}
            </p>
          </section>
        ))
      ) : (
        <p className={ui.section}>
          {t("The first report appears after the first full month.", "पहली रिपोर्ट पहला पूरा महीना होने पर आएगी।")}
        </p>
      )}
    </Page>
  );
}
