"use client";

import { useParams } from "next/navigation";
import ui from "@/components/ui.module.css";
import { pick } from "@/lib/pick";

export default function NotFound() {
  const lang = useParams().lang === "hi" ? "hi" : "en";
  const t = pick(lang);
  return (
    <main id="content" className={`${ui.page} ${ui.narrow}`}>
      <h1>{t("This page does not exist", "यह पेज मौजूद नहीं है")}</h1>
      <p className={ui.lead}>
        {t("It may have been removed, or the address has a mistake.", "शायद इसे हटा दिया गया है, या पते में गलती है।")}
      </p>
      <p className={ui.row}>
        <a className={ui.button} href={`/${lang}/search`}>
          {t("Search properties", "संपत्ति खोजें")}
        </a>
        <a href={`/${lang}`}>{t("Go to the first page", "पहले पेज पर जाएँ")}</a>
      </p>
    </main>
  );
}
