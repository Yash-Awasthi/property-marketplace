import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { Page } from "@/components/page";
import { pageData } from "@/lib/page-data";
import { idAtEnd, placeKind, placePath } from "@/lib/paths";
import { load, loadOrNull } from "@/lib/server-api";
import { isLanguage, type Language } from "@/lib/site";
import type { SearchReply } from "@/lib/types";
import type { Listings } from "./listings";

import { about, PlaceView } from "./view";

const find = cache(async (lang: Language, kind: string, last: string) => {
  const wanted = placeKind(kind);
  const id = idAtEnd(last);
  if (!wanted || !id) return null;
  const found = await loadOrNull<Listings>(
    `/localities/${id}/listings?type=${wanted.type}&intent=${wanted.intent}`,
    lang,
  );
  return found && { ...wanted, found };
});

export async function generateMetadata({ params }: PageProps<"/[lang]/in/[...place]">): Promise<Metadata> {
  const { lang, place: parts } = await params;
  if (!isLanguage(lang) || parts.length !== 2) return {};
  const page = await find(lang, parts[0]!, parts[1]!);
  if (!page) return { robots: { index: false } };
  return pageData(about(lang, page));
}

export default async function PlacePage({ params }: PageProps<"/[lang]/in/[...place]">) {
  const { lang, place: parts } = await params;
  if (!isLanguage(lang) || parts.length !== 2) notFound();
  const page = await find(lang, parts[0]!, parts[1]!);
  if (!page) notFound();
  const { found, type, intent } = page;
  const { place } = found;
  const path = placePath(lang, type, intent, place);
  if (`/${lang}/in/${parts.join("/")}` !== path) permanentRedirect(path);

  const list = await load<SearchReply>(`/search?intent=${intent}&type=${type}&locality=${place.id}`, lang).catch(
    () => null,
  );
  return (
    <Page lang={lang} path={path.slice(lang.length + 1)}>
      <PlaceView lang={lang} page={page} list={list} />
    </Page>
  );
}
