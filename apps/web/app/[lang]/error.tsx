"use client";

import { useParams } from "next/navigation";
import { useEffect } from "react";
import ui from "@/components/ui.module.css";
import { reportFault } from "@/lib/page-fault";
import { pick } from "@/lib/pick";

export default function Fault({ error, retry }: { error: Error; retry: () => void }) {
  useEffect(() => reportFault(error), [error]);
  const lang = useParams().lang === "hi" ? "hi" : "en";
  const t = pick(lang);
  return (
    <main id="content" className={`${ui.page} ${ui.narrow}`}>
      <h1>{t("This page could not be shown", "यह पेज नहीं दिखाया जा सका")}</h1>
      <p className={ui.lead}>
        {t(
          "The fault is on our side. Nothing you saved is lost. Please try again in a minute.",
          "गड़बड़ी हमारी तरफ़ है। आपका सहेजा हुआ कुछ भी नहीं खोया। एक मिनट बाद फिर कोशिश करें।",
        )}
      </p>
      <p className={ui.row}>
        <button type="button" className={ui.button} onClick={() => retry()}>
          {t("Try again", "फिर कोशिश करें")}
        </button>
        <a href={`/${lang}`}>{t("Go to the first page", "पहले पेज पर जाएँ")}</a>
      </p>
    </main>
  );
}
