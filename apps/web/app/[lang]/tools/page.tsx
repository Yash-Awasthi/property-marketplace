import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { pageData } from "@/lib/page-data";
import { isLanguage } from "@/lib/site";
import { Area, Cost, Emi, Value } from "./tools";

import { about, ToolsView } from "./view";
export async function generateMetadata({ params }: PageProps<"/[lang]/tools">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? pageData(about(lang)) : {};
}

export default async function Tools({ params }: PageProps<"/[lang]/tools">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  return (
    <Page lang={lang} path="/tools" narrow>
      <ToolsView
        lang={lang}
        emi={<Emi lang={lang} />}
        cost={<Cost lang={lang} />}
        area={<Area lang={lang} />}
        value={<Value lang={lang} />}
      />
    </Page>
  );
}
