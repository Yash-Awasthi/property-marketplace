import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { isLanguage } from "@/lib/site";
import { pick } from "@/lib/text";
import { AppealPanel } from "../report/forms";

import { AppealView } from "./view";
export async function generateMetadata({ params }: PageProps<"/[lang]/appeal">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? { title: pick(lang)("Appeal", "अपील"), robots: { index: false } } : {};
}

export default async function Appeal({ params }: PageProps<"/[lang]/appeal">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  return (
    <Page lang={lang} path="/appeal" narrow>
      <AppealView lang={lang} panel={<AppealPanel lang={lang} />} />
    </Page>
  );
}
