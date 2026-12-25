import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import ui from "@/components/ui.module.css";
import { COPY } from "@/lib/copy";
import { pageData } from "@/lib/page-data";
import { isLanguage } from "@/lib/site";
import { ListForm } from "./list-form";

export async function generateMetadata({ params }: PageProps<"/[lang]/list">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? pageData({ lang, path: "/list", title: COPY[lang].listPage.title }) : {};
}

export default async function List({ params }: PageProps<"/[lang]/list">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const copy = COPY[lang].listPage;
  return (
    <Page lang={lang} path="/list" narrow>
      <h1>{copy.title}</h1>
      <p className={ui.lead}>{copy.body}</p>
      <details className={ui.section}>
        <summary>{copy.ready}</summary>
        <ul>
          {copy.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </details>
      <ListForm lang={lang} />
    </Page>
  );
}
