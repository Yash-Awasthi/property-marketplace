import type { ReactNode } from "react";
import ui from "@/components/ui.module.css";
import type { About } from "@/lib/page-data";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import styles from "./tools.module.css";

export const about = (lang: Language): About => ({ lang, path: "/tools", title: pick(lang)("Tools", "औज़ार") });

export function ToolsView({
  lang,
  emi,
  cost,
  area,
  value,
}: {
  lang: Language;
  emi?: ReactNode;
  cost?: ReactNode;
  area?: ReactNode;
  value?: ReactNode;
}) {
  const t = pick(lang);
  const sections = [
    ["emi", t("Monthly loan payment", "लोन की मासिक किस्त"), emi],
    ["cost", t("Total cost of buying", "खरीद का कुल खर्च"), cost],
    ["area", t("Area converter", "क्षेत्रफल बदलें"), area],
    ["value", t("Asking price estimate", "माँगी जा रही कीमत का अनुमान"), value],
  ] as const;
  return (
    <div className={ui.parts}>
      <h1>{t("Tools", "औज़ार")}</h1>
      <nav className={`${ui.links} ${styles.links}`} aria-label={t("On this page", "इस पेज पर")}>
        {sections.map(([id, heading]) => (
          <a key={id} href={`#${id}`}>
            {heading}
          </a>
        ))}
      </nav>
      {sections.map(([id, heading, tool], index) => (
        <section key={id} id={id} className={ui.section} data-beside={index ? undefined : ""}>
          <h2>{heading}</h2>
          {tool}
        </section>
      ))}
    </div>
  );
}
