import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { isLanguage } from "@/lib/site";
import { pick } from "@/lib/text";
import { FollowForm, ReportForm } from "./forms";

import { ReportView, subjectOf } from "./view";
export async function generateMetadata({ params }: PageProps<"/[lang]/report">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? { title: pick(lang)("Report a problem", "शिकायत करें"), robots: { index: false } } : {};
}

export default async function Report({ params, searchParams }: PageProps<"/[lang]/report">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  return (
    <Page lang={lang} path="/report" narrow>
      <ReportView
        lang={lang}
        form={<ReportForm lang={lang} subject={subjectOf(await searchParams)} />}
        follow={<FollowForm lang={lang} />}
      />
    </Page>
  );
}
