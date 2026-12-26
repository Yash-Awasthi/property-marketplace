import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Page } from "@/components/page";
import { pageData } from "@/lib/page-data";
import { load, loadOrNull } from "@/lib/server-api";
import { isLanguage, type Language } from "@/lib/site";
import type { Listings } from "../../in/[...place]/listings";
import { OwnReview } from "./own-review";
import type { Reviews } from "./reviews";

import { about, LocalityView, type Place, type Prices } from "./view";

/** Asked once for the title and the page, also when answers are not kept. */
const find = cache((id: string, lang: Language) => loadOrNull<Place>(`/localities/${encodeURIComponent(id)}`, lang));

export async function generateMetadata({ params }: PageProps<"/[lang]/locality/[id]">): Promise<Metadata> {
  const { lang, id } = await params;
  if (!isLanguage(lang)) return {};
  const place = await find(id, lang);
  if (!place) return {};
  return pageData(about(lang, place));
}

export default async function LocalityPage({ params }: PageProps<"/[lang]/locality/[id]">) {
  const { lang, id } = await params;
  if (!isLanguage(lang)) notFound();
  const place = await find(id, lang);
  if (!place) notFound();
  const [prices, pages, reviews] = await Promise.all([
    load<Prices>(`/localities/${place.id}/prices`, lang),
    // Any one type and intent gives the list of all of them that have a page.
    load<Listings>(`/localities/${place.id}/listings?type=flat&intent=sale`, lang).catch(() => null),
    load<Reviews>(`/localities/${place.id}/reviews`, lang).catch(() => null),
  ]);
  return (
    <Page lang={lang} path={`/locality/${id}`}>
      <LocalityView
        lang={lang}
        place={place}
        prices={prices}
        pages={pages}
        reviews={reviews}
        own={<OwnReview lang={lang} id={place.id} />}
      />
    </Page>
  );
}
