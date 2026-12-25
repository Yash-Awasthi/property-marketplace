import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { Page } from "@/components/page";
import { load, loadOrNull } from "@/lib/server-api";
import { isLanguage, type Language } from "@/lib/site";
import type { PageData } from "./shown";
import { type Distances, type History, isClosed, PropertyView, titleOf } from "./view";

const find = cache((id: string, lang: Language) =>
  loadOrNull<PageData>(`/properties/${encodeURIComponent(id)}`, lang, true),
);

export async function generateMetadata({ params }: PageProps<"/[lang]/property/[id]">): Promise<Metadata> {
  const { lang, id } = await params;
  if (!isLanguage(lang)) return {};
  const property = await find(id, lang);
  if (!property || property.movedTo) return { robots: { index: false } };
  const demonstration = property.details.demonstration === true;
  return {
    title: titleOf(property, lang),
    description: property.typedAddress || undefined,
    robots: { index: !isClosed(property) && !demonstration },
    alternates: { languages: { en: `/en/property/${id}`, hi: `/hi/property/${id}` } },
  };
}

export default async function PropertyPage({ params }: PageProps<"/[lang]/property/[id]">) {
  const { lang, id } = await params;
  if (!isLanguage(lang)) notFound();
  const property = await find(id, lang);
  if (!property) notFound();
  // Temporary: staff can separate a merge again.
  if (property.movedTo) redirect(`/${lang}/property/${property.movedTo}`);
  const [history, distances] = isClosed(property)
    ? [null, null]
    : await Promise.all([
        load<History>(`/properties/${property.id}/history`, lang).catch(() => null),
        property.exactPlace === false
          ? null
          : load<Distances>(`/properties/${property.id}/distances`, lang).catch(() => null),
      ]);
  return (
    <Page lang={lang} path={`/property/${property.id}`}>
      <PropertyView property={property} lang={lang} history={history} distances={distances} />
    </Page>
  );
}
