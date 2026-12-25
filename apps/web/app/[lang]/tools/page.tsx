import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import ui from "@/components/ui.module.css";
import { pageData } from "@/lib/page-data";
import { isLanguage } from "@/lib/site";
import { pick } from "@/lib/text";
import { Area, Cost, Emi, Value } from "./tools";
import styles from "./tools.module.css";

export async function generateMetadata({ params }: PageProps<"/[lang]/tools">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? pageData({ lang, path: "/tools", title: pick(lang)("Tools", "औज़ार") }) : {};
}

export default async function Tools({ params }: PageProps<"/[lang]/tools">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const t = pick(lang);
  const sections = [
    ["emi", t("Monthly loan payment", "लोन की मासिक किस्त"), Emi],
    ["cost", t("Total cost of buying", "खरीद का कुल खर्च"), Cost],
    ["area", t("Area converter", "क्षेत्रफल बदलें"), Area],
    ["value", t("Asking price estimate", "माँगी जा रही कीमत का अनुमान"), Value],
  ] as const;
  return (
    <Page lang={lang} path="/tools" narrow>
      <h1>{t("Tools", "औज़ार")}</h1>
      <nav className={`${ui.row} ${styles.links}`} aria-label={t("On this page", "इस पेज पर")}>
        {sections.map(([id, heading]) => (
          <a key={id} href={`#${id}`}>
            {heading}
          </a>
        ))}
      </nav>
      {sections.map(([id, heading, Tool]) => (
        <section key={id} id={id} className={ui.section}>
          <h2>{heading}</h2>
          <Tool lang={lang} />
        </section>
      ))}
    </Page>
  );
}
