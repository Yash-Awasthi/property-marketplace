import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { JsonLd } from "@/components/json-ld";
import { Page } from "@/components/page";
import { RememberSeen } from "@/components/recent";
import { Similar, type SimilarReply } from "@/components/similar";
import { area, priceRange } from "@/lib/format";
import { pageData, pageUrl } from "@/lib/page-data";
import { districtName, idAtEnd, propertyPath } from "@/lib/paths";
import { load, loadOrNull } from "@/lib/server-api";
import { isLanguage, type Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import type { PageData } from "./shown";
import { structured } from "./structured";
import { type Distances, type History, isClosed, PropertyView, placeOf, titleOf } from "./view";

/** The last part of the address: words for people, then the id. */
const find = cache((slug: string, lang: Language) => {
  const id = idAtEnd(slug);
  return id ? loadOrNull<PageData>(`/properties/${id}`, lang) : Promise.resolve(null);
});

/** Only facts of the page, never the typed address or a seller's name. */
function described(property: PageData, lang: Language) {
  const t = pick(lang);
  const place = placeOf(property, lang);
  const size = area(property.areaSqft, lang, property.type === "farmland");
  const prices = property.sellers.flatMap((seller) => (seller.intent === "sale" ? (seller.pricePaise ?? []) : []));
  const price = !isClosed(property) && prices.length;
  const asked = price ? priceRange(Math.min(...prices), Math.max(...prices), lang) : "";
  return `${typeName(lang, property.type)}, ${place}, ${districtName(lang, property)}. ${size}.${
    asked && t(` ${asked} for sale.`, ` बिक्री के लिए ${asked}।`)
  }`;
}

export async function generateMetadata({ params }: PageProps<"/[lang]/property/[id]">): Promise<Metadata> {
  const { lang, id } = await params;
  if (!isLanguage(lang)) return {};
  const property = await find(id, lang);
  if (!property || property.movedTo) return { robots: { index: false } };
  return pageData({
    lang,
    // A project has one address for search engines: that of its project page, when it has one.
    path: property.project?.id === property.id ? `/projects/${property.id}` : (to) => propertyPath(to, property),
    title: titleOf(property, lang),
    description: described(property, lang),
    index: !isClosed(property) && property.details.demonstration !== true,
    picture: { property: property.id },
  });
}

export default async function PropertyPage({ params }: PageProps<"/[lang]/property/[id]">) {
  const { lang, id } = await params;
  if (!isLanguage(lang)) notFound();
  const property = await find(id, lang);
  if (!property) notFound();
  // Temporary: staff can separate a merge again.
  if (property.movedTo) redirect(`/${lang}/property/${property.movedTo}`);
  const alike = load<SimilarReply>(`/properties/${property.id}/similar`, lang).catch(() => null);
  const [history, distances] = isClosed(property)
    ? [null, null]
    : await Promise.all([
        load<History>(`/properties/${property.id}/history`, lang).catch(() => null),
        property.exactPlace === false
          ? null
          : load<Distances>(`/properties/${property.id}/distances`, lang).catch(() => null),
      ]);
  const similar = await alike;
  const path = propertyPath(lang, property);
  return (
    <Page lang={lang} path={path.slice(lang.length + 1)}>
      <PropertyView property={property} lang={lang} history={history} distances={distances} />
      <Similar lang={lang} data={similar} />
      {!isClosed(property) && (
        <RememberSeen id={property.id} path={path.slice(lang.length + 1)} name={titleOf(property, lang)} />
      )}
      {!isClosed(property) && property.details.demonstration !== true && (
        <JsonLd
          data={structured(property, lang, titleOf(property, lang), pageUrl(lang, path.slice(lang.length + 1)))}
        />
      )}
    </Page>
  );
}
