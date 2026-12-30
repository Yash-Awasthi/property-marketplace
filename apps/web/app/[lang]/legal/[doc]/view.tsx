import { marked } from "marked";
import ui from "@/components/ui.module.css";
import { DOCS, type Doc, type legalText } from "@/lib/legal-texts";
import { pick } from "@/lib/pick";

/** Markdown of docs/legal as the page shows it. */
export async function drawn({ source, written, draft }: ReturnType<typeof legalText>) {
  // The page has its own heading, and links between the files lead nowhere here.
  const html = await marked.parse(source.replace(/^# .*$/m, "").replace(/\[([^\]]+)\]\((?!https?:)[^)]+\)/g, "$1"));
  return { html, written, draft };
}
type Text = Awaited<ReturnType<typeof drawn>>;

import type { About } from "@/lib/page-data";
import type { Language } from "@/lib/site";

export const about = (lang: Language, doc: Doc): About => ({
  lang,
  path: `/legal/${doc}`,
  title: DOCS[doc].name[lang === "hi" ? 1 : 0],
});

export function LegalView({ lang, doc, text: { html, written, draft } }: { lang: Language; doc: Doc; text: Text }) {
  const t = pick(lang);
  return (
    <div className={ui.parts}>
      <h1>{DOCS[doc].name[lang === "hi" ? 1 : 0]}</h1>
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
    </div>
  );
}
