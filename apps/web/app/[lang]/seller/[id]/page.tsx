import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { SellerBlocked } from "@/components/blocked";
import { Page } from "@/components/page";
import { pageData } from "@/lib/page-data";
import { loadOrNull } from "@/lib/server-api";
import { isLanguage, type Language } from "@/lib/site";

import { about, type SellerPage, SellerView } from "./view";

/** The title and the page need the same answer, which is not kept between visits. */
const find = cache((id: string, lang: Language) => loadOrNull<SellerPage>(`/sellers/${encodeURIComponent(id)}`, lang));

/** Brokers and builders are offered to search engines. A private owner is not. */
export async function generateMetadata({ params }: PageProps<"/[lang]/seller/[id]">): Promise<Metadata> {
  const { lang, id } = await params;
  if (!isLanguage(lang)) return {};
  const seller = await find(id, lang);
  if (!seller) return { robots: { index: false } };
  return pageData(about(lang, id, seller));
}

export default async function Seller({ params }: PageProps<"/[lang]/seller/[id]">) {
  const { lang, id } = await params;
  if (!isLanguage(lang)) notFound();
  const seller = await find(id, lang);
  if (!seller) notFound();
  return (
    <Page lang={lang} path={`/seller/${id}`}>
      <SellerView lang={lang} id={id} seller={seller} blocked={<SellerBlocked lang={lang} sellerId={id} />} />
    </Page>
  );
}
