import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { loadOrNull } from "@/lib/server-api";
import { isLanguage } from "@/lib/site";

import { type Shared, SharedVisitView } from "./view";
export const metadata: Metadata = { robots: { index: false }, referrer: "no-referrer" };

export default async function SharedVisit({ params }: PageProps<"/[lang]/shared-visit/[token]">) {
  const { lang, token } = await params;
  if (!isLanguage(lang)) notFound();
  const visit = await loadOrNull<Shared>(`/shared-visits/${encodeURIComponent(token)}`, lang);
  return (
    <Page lang={lang} path={`/shared-visit/${token}`} narrow>
      <SharedVisitView lang={lang} visit={visit} />
    </Page>
  );
}
