import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { pageData } from "@/lib/page-data";
import { isLanguage } from "@/lib/site";

import { about, GuidesView } from "./view";
export async function generateMetadata({ params }: PageProps<"/[lang]/guides">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? pageData(about(lang)) : {};
}

export default async function Guides({ params }: PageProps<"/[lang]/guides">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  return (
    <Page lang={lang} path="/guides" narrow>
      <GuidesView lang={lang} />
    </Page>
  );
}
