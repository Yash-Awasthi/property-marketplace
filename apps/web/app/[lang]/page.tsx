import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Header } from "@/components/chrome";
import { LandMap } from "@/components/land-map";
import { Recent } from "@/components/recent";
import { COPY } from "@/lib/copy";
import { pageData } from "@/lib/page-data";
import { load } from "@/lib/server-api";
import { isLanguage, LOCALE } from "@/lib/site";
import type { HomeReply } from "@/lib/types";

import { about, HomeView } from "./view";
export async function generateMetadata({ params }: PageProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? pageData(about(lang)) : {};
}

export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  return (
    <HomeView
      lang={lang}
      home={await load<HomeReply>("/home", lang).catch(() => null)}
      header={<Header copy={COPY[lang]} lang={lang} />}
      map={<LandMap text={COPY[lang].map} locale={LOCALE[lang]} />}
      recent={<Recent lang={lang} />}
    />
  );
}
