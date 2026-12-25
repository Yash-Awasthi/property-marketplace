import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import ui from "@/components/ui.module.css";
import { isLanguage } from "@/lib/site";
import { pick } from "@/lib/text";
import { FollowForm, ReportForm } from "./forms";

export async function generateMetadata({ params }: PageProps<"/[lang]/report">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? { title: pick(lang)("Report a problem", "शिकायत करें"), robots: { index: false } } : {};
}

const SUBJECTS = ["property", "offer", "account", "message", "media", "review"];

export default async function Report({ params, searchParams }: PageProps<"/[lang]/report">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const { type, id } = await searchParams;
  const t = pick(lang);
  const subject =
    typeof type === "string" && SUBJECTS.includes(type) && typeof id === "string" && /^[0-9a-f-]{36}$/.test(id)
      ? { type, id }
      : null;
  return (
    <Page lang={lang} path="/report" narrow>
      <h1>{t("Report a problem", "शिकायत करें")}</h1>
      <p className={ui.lead}>
        {t(
          "You do not need an account. You get a number and a date by which we must answer. In danger, call 112. If you lost money, call 1930.",
          "खाते की ज़रूरत नहीं। आपको एक नंबर और जवाब की अंतिम तारीख मिलती है। खतरे में हों तो 112 पर कॉल करें। पैसे चले गए हों तो 1930 पर।",
        )}
      </p>
      <p>
        {t(
          "A message can be reported only from the chat. Sign in and open the chat: a message with a warning has its own report link. For any other, report the person and say which message.",
          "संदेश की शिकायत केवल चैट से होती है। साइन इन करके चैट खोलें: चेतावनी वाले संदेश के साथ शिकायत का लिंक होता है। बाकी के लिए उस व्यक्ति की शिकायत करें और बताएँ कौन सा संदेश।",
        )}{" "}
        <a href={`/${lang}/legal/grievance`}>{t("Complaints policy", "शिकायत नीति")}</a>
      </p>
      <ReportForm lang={lang} subject={subject} />
      <section className={ui.section}>
        <h2>{t("Follow a report", "शिकायत की स्थिति देखें")}</h2>
        <FollowForm lang={lang} />
      </section>
    </Page>
  );
}
