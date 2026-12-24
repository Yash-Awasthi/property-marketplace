import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { marked } from "marked";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import ui from "@/components/ui.module.css";
import { isLanguage, LANGUAGES } from "@/lib/site";
import { pick } from "@/lib/text";

const DOCS = {
  privacy: { file: "privacy-notice.md", name: ["Privacy notice", "निजता सूचना"] },
  terms: { file: "terms-of-use.md", name: ["Terms of use", "उपयोग की शर्तें"] },
  grievance: { file: "grievance-policy.md", name: ["Complaints policy", "शिकायत नीति"] },
  ranking: { file: "listing-ranking-policy.md", name: ["How results are ordered", "नतीजों का क्रम"] },
} as const;

export const dynamicParams = false;
export const generateStaticParams = () => LANGUAGES.flatMap((lang) => Object.keys(DOCS).map((doc) => ({ lang, doc })));

export async function generateMetadata({ params }: PageProps<"/[lang]/legal/[doc]">): Promise<Metadata> {
  const { lang, doc } = await params;
  if (!isLanguage(lang) || !Object.hasOwn(DOCS, doc)) return {};
  return { title: DOCS[doc as keyof typeof DOCS].name[lang === "hi" ? 1 : 0] };
}

export default async function Legal({ params }: PageProps<"/[lang]/legal/[doc]">) {
  const { lang, doc } = await params;
  if (!isLanguage(lang) || !Object.hasOwn(DOCS, doc)) notFound();
  const { file, name } = DOCS[doc as keyof typeof DOCS];
  const t = pick(lang);
  const source = await readFile(join(process.cwd(), "../../docs/legal", file), "utf8");
  // The page has its own heading, and links between the draft files lead nowhere here.
  const html = await marked.parse(source.replace(/^# .*$/m, "").replace(/\[([^\]]+)\]\((?!https?:)[^)]+\)/g, "$1"));
  return (
    <Page lang={lang} path={`/legal/${doc}`} narrow>
      <h1>{name[lang === "hi" ? 1 : 0]}</h1>
      <p className={`${ui.note} ${ui.section}`}>
        {t(
          "This is a draft. A lawyer must review it before the service opens.",
          "यह मसौदा अभी अंग्रेज़ी में है। सेवा शुरू होने से पहले वकील इसे जाँचेंगे और हिंदी रूप यहाँ आएगा।",
        )}
      </p>
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: the text comes from this repository, not from users */}
      <div className={ui.text} lang="en" dangerouslySetInnerHTML={{ __html: html }} />
    </Page>
  );
}
