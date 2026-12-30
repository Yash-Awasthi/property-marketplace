import type { ReactNode } from "react";
import ui from "@/components/ui.module.css";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";

const SUBJECTS = ["property", "offer", "account", "message", "media", "review", "locality_review", "business"];

/** What the address says the report is about, if it is one of ours. */
export const subjectOf = ({ type, id }: Record<string, string | string[] | undefined>) =>
  typeof type === "string" && SUBJECTS.includes(type) && typeof id === "string" && /^[0-9a-f-]{36}$/.test(id)
    ? { type, id }
    : null;

export function ReportView({ lang, form, follow }: { lang: Language; form?: ReactNode; follow?: ReactNode }) {
  const t = pick(lang);
  return (
    <>
      <h1>{t("Report a problem", "शिकायत करें")}</h1>
      <p className={ui.lead}>
        {t(
          "You do not need an account. You get a number and a date by which we must answer. In danger, call 112. If you lost money, call 1930.",
          "खाते की ज़रूरत नहीं। आपको एक नंबर और जवाब की अंतिम तारीख मिलती है। खतरे में हों तो 112 पर कॉल करें। पैसे चले गए हों तो 1930 पर।",
        )}
      </p>
      <p>
        {t(
          "A message can be reported only from the chat. Sign in, open the chat and press the flag under the message.",
          "संदेश की शिकायत केवल बातचीत से होती है। साइन इन करके बातचीत खोलें और संदेश के नीचे झंडे का निशान दबाएँ।",
        )}{" "}
        <a href={`/${lang}/legal/grievance`}>{t("Complaints policy", "शिकायत नीति")}</a>
      </p>
      {form}
      <section className={ui.section}>
        <h2>{t("Follow a report", "शिकायत की स्थिति देखें")}</h2>
        {follow}
      </section>
    </>
  );
}
