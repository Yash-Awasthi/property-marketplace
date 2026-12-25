import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { isLanguage } from "@/lib/site";
import { pick } from "@/lib/text";
import { ExpertRequest } from "./answer";

export async function generateMetadata({ params }: PageProps<"/[lang]/expert-request">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLanguage(lang)) return {};
  return {
    title: pick(lang)("A request for your help", "आपसे मदद का अनुरोध"),
    robots: { index: false },
    referrer: "no-referrer",
  };
}

export default async function ExpertRequestPage({ params }: PageProps<"/[lang]/expert-request">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  return (
    <Page lang={lang} path="/expert-request" narrow>
      <ExpertRequest lang={lang} />
    </Page>
  );
}
