import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { pageData } from "@/lib/page-data";
import { load } from "@/lib/server-api";
import { isLanguage } from "@/lib/site";

import { about, askedOf, type Prices, PricesView } from "./view";
export async function generateMetadata({ params, searchParams }: PageProps<"/[lang]/prices">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLanguage(lang)) return {};
  const plain = !Object.keys(await searchParams).length;
  return pageData(about(lang, plain));
}

export default async function PricesPage({ params, searchParams }: PageProps<"/[lang]/prices">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const asked = askedOf(await searchParams);
  const { intent, type, page } = asked;
  const prices = await load<Prices>(`/prices?intent=${intent}&type=${type}&page=${page}`, lang).catch(() => null);
  return (
    <Page lang={lang} path="/prices">
      <PricesView lang={lang} asked={asked} prices={prices} />
    </Page>
  );
}
