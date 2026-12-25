import { marked } from "marked";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import ui from "@/components/ui.module.css";
import { checkLegalTexts, DOCS, type Doc, legalText } from "@/lib/legal-texts";
import { pageData } from "@/lib/page-data";
import { isLanguage, LANGUAGES } from "@/lib/site";
import { pick } from "@/lib/text";

export const dynamicParams = false;
/** Runs while the site is built, so the texts are part of the built pages. */
export const generateStaticParams = () => {
  checkLegalTexts();
  return LANGUAGES.flatMap((lang) => Object.keys(DOCS).map((doc) => ({ lang, doc })));
};

export async function generateMetadata({ params }: PageProps<"/[lang]/legal/[doc]">): Promise<Metadata> {
  const { lang, doc } = await params;
  if (!isLanguage(lang) || !Object.hasOwn(DOCS, doc)) return {};
  return pageData({ lang, path: `/legal/${doc}`, title: DOCS[doc as Doc].name[lang === "hi" ? 1 : 0] });
}

export default async function Legal({ params }: PageProps<"/[lang]/legal/[doc]">) {
  const { lang, doc } = await params;
  if (!isLanguage(lang) || !Object.hasOwn(DOCS, doc)) notFound();
  const t = pick(lang);
  const { source, written, draft } = legalText(doc as Doc, lang);
  // The page has its own heading, and links between the files lead nowhere here.
  const html = await marked.parse(source.replace(/^# .*$/m, "").replace(/\[([^\]]+)\]\((?!https?:)[^)]+\)/g, "$1"));
  return (
    <Page lang={lang} path={`/legal/${doc}`} narrow>
      <h1>{DOCS[doc as Doc].name[lang === "hi" ? 1 : 0]}</h1>
      {draft && (
        <p className={`${ui.note} ${ui.section}`}>
          {t(
            "This is a draft. A lawyer must review it before the service opens.",
            "यह मसौदा है। सेवा शुरू होने से पहले वकील इसे जाँचेंगे।",
          )}
        </p>
      )}
      {written !== lang && (
        <p className={`${ui.note} ${ui.section}`}>
          {t("This text is not yet available in your language.", "हिंदी रूप अभी तैयार नहीं है। नीचे अंग्रेज़ी पाठ है।")}
        </p>
      )}
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: the text comes from this repository, not from users */}
      <div className={ui.text} lang={written} dangerouslySetInnerHTML={{ __html: html }} />
    </Page>
  );
}
