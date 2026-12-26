import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { loadOrNull } from "@/lib/server-api";
import { isLanguage } from "@/lib/site";
import { pick } from "@/lib/text";
import type { CompareCard } from "@/lib/types";
import { Remove } from "./remove";

import { CompareView, removes } from "./view";
export async function generateMetadata({ params }: PageProps<"/[lang]/compare">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? { title: pick(lang)("Compare", "तुलना"), robots: { index: false } } : {};
}

export default async function ComparePage({ params, searchParams }: PageProps<"/[lang]/compare">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const { ids } = await searchParams;
  const wanted = typeof ids === "string" ? ids : "";
  const mine = !wanted && (await cookies()).has("signed_in");
  const from = wanted ? `/properties?ids=${encodeURIComponent(wanted)}` : mine ? "/me/comparison" : null;
  const reply = from ? await loadOrNull<{ items: CompareCard[] }>(from, lang, mine).catch(() => null) : null;
  const items = reply?.items ?? [];
  return (
    <Page lang={lang} path={`/compare${wanted ? `?ids=${wanted}` : ""}`}>
      <CompareView
        lang={lang}
        items={items}
        {...Object.fromEntries(
          items.map((item, index) => [
            `remove${index}`,
            <Remove key={item.id} lang={lang} {...removes(items, index, lang, Boolean(wanted))} />,
          ]),
        )}
      />
    </Page>
  );
}
