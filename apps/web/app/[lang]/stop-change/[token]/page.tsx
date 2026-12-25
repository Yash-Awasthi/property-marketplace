import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { isLanguage } from "@/lib/site";
import { pick } from "@/lib/text";
import { StopChange } from "./stop";

export async function generateMetadata({ params }: PageProps<"/[lang]/stop-change/[token]">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLanguage(lang)) return {};
  // The address holds the token.
  return {
    title: pick(lang)("Stop a change", "बदलाव रोकें"),
    robots: { index: false },
    referrer: "no-referrer",
  };
}

export default async function StopChangePage({ params }: PageProps<"/[lang]/stop-change/[token]">) {
  const { lang, token } = await params;
  if (!isLanguage(lang)) notFound();
  return (
    <Page lang={lang} path={`/stop-change/${token}`} narrow>
      <StopChange lang={lang} token={token} />
    </Page>
  );
}
