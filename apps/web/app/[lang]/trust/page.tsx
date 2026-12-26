import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { pageData } from "@/lib/page-data";
import { loadOrNull } from "@/lib/server-api";
import { isLanguage } from "@/lib/site";

import { about, type Reports, TrustView } from "./view";
export async function generateMetadata({ params }: PageProps<"/[lang]/trust">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? pageData(about(lang)) : {};
}

export default async function Trust({ params }: PageProps<"/[lang]/trust">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const reply = await loadOrNull<Reports>("/trust-report", lang);
  return (
    <Page lang={lang} path="/trust">
      <TrustView lang={lang} reply={reply} />
    </Page>
  );
}
