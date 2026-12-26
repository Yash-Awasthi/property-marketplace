import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { pageData } from "@/lib/page-data";
import { isLanguage } from "@/lib/site";
import { ListForm } from "./list-form";

import { about, ListView } from "./view";
export async function generateMetadata({ params }: PageProps<"/[lang]/list">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? pageData(about(lang)) : {};
}

export default async function List({ params }: PageProps<"/[lang]/list">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  return (
    <Page lang={lang} path="/list" narrow>
      <ListView lang={lang} form={<ListForm lang={lang} />} />
    </Page>
  );
}
