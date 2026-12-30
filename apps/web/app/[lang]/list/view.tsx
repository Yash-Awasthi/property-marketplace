import type { ReactNode } from "react";
import ui from "@/components/ui.module.css";
import { COPY } from "@/lib/copy";
import type { About } from "@/lib/page-data";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";

export const about = (lang: Language): About => ({ lang, path: "/list", title: COPY[lang].listPage.title });

export function ListView({ lang, form }: { lang: Language; form?: ReactNode }) {
  const copy = COPY[lang].listPage;
  return (
    <>
      <h1>{copy.title}</h1>
      <p className={ui.lead}>
        {copy.body} <a href={`/${lang}/listing-prices`}>{pick(lang)("What a listing costs", "लिस्टिंग का शुल्क")}</a>
      </p>
      <details style={{ marginTop: 20 }}>
        <summary>{copy.ready}</summary>
        <ul className={ui.points} style={{ marginTop: 16 }}>
          {copy.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </details>
      {form}
    </>
  );
}
