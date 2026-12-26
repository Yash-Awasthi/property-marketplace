import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { pageData } from "@/lib/page-data";
import { load } from "@/lib/server-api";
import { isLanguage } from "@/lib/site";
import type { SearchReply } from "@/lib/types";

import { about, CommercialView } from "./view";
export async function generateMetadata({ params }: PageProps<"/[lang]/commercial">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLanguage(lang)) return {};
  return pageData(about(lang));
}

export default async function CommercialPage({ params }: PageProps<"/[lang]/commercial">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const find = (intent: string) =>
    load<SearchReply>(`/search?intent=${intent}&type=commercial_unit,building`, lang).catch(() => null);
  const [rent, sale] = await Promise.all([find("rent"), find("sale")]);
  return (
    <Page lang={lang} path="/commercial">
      <CommercialView lang={lang} rent={rent} sale={sale} />
    </Page>
  );
}
