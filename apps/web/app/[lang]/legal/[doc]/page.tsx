import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { checkLegalTexts, DOCS, type Doc, legalText } from "@/lib/legal-texts";
import { pageData } from "@/lib/page-data";
import { isLanguage, LANGUAGES } from "@/lib/site";

import { about, drawn, LegalView } from "./view";
export const dynamicParams = false;
/** Runs while the site is built, so the texts are part of the built pages. */
export const generateStaticParams = () => {
  checkLegalTexts();
  return LANGUAGES.flatMap((lang) => Object.keys(DOCS).map((doc) => ({ lang, doc })));
};

export async function generateMetadata({ params }: PageProps<"/[lang]/legal/[doc]">): Promise<Metadata> {
  const { lang, doc } = await params;
  if (!isLanguage(lang) || !Object.hasOwn(DOCS, doc)) return {};
  return pageData(about(lang, doc as Doc));
}

export default async function Legal({ params }: PageProps<"/[lang]/legal/[doc]">) {
  const { lang, doc } = await params;
  if (!isLanguage(lang) || !Object.hasOwn(DOCS, doc)) notFound();
  return (
    <Page lang={lang} path={`/legal/${doc}`} narrow>
      <LegalView lang={lang} doc={doc as Doc} text={await drawn(legalText(doc as Doc, lang))} />
    </Page>
  );
}
