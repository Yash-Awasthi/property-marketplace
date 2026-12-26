import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { pageData } from "@/lib/page-data";
import { isLanguage } from "@/lib/site";

import { about, ReraView } from "./view";
export async function generateMetadata({ params }: PageProps<"/[lang]/rera">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLanguage(lang)) return {};
  return pageData(about(lang));
}

export default async function ReraPage({ params }: PageProps<"/[lang]/rera">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  return (
    <Page lang={lang} path="/rera" narrow>
      <ReraView lang={lang} />
    </Page>
  );
}
