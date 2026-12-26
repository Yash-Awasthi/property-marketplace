import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { Gallery } from "@/components/gallery";
import { JsonLd } from "@/components/json-ld";
import { Page } from "@/components/page";
import { RememberSeen } from "@/components/recent";
import { Share } from "@/components/share";
import { Similar, type SimilarReply } from "@/components/similar";
import { pageData, pageUrl } from "@/lib/page-data";
import { idAtEnd, propertyPath } from "@/lib/paths";
import { load, loadOrNull } from "@/lib/server-api";
import { isLanguage, type Language } from "@/lib/site";
import { about } from "./about";
import { Compare, Contact, LandRecord, LiveNote, MyPlace, PropertyMap, Save } from "./parts";
import type { PageData } from "./shown";
import { structured } from "./structured";
import { type Distances, type History, isClosed, mapOf, PropertyView, sharedAs, titleOf } from "./view";

/** The last part of the address: words for people, then the id. */
const find = cache((slug: string, lang: Language) => {
  const id = idAtEnd(slug);
  return id ? loadOrNull<PageData>(`/properties/${id}`, lang) : Promise.resolve(null);
});

export async function generateMetadata({ params }: PageProps<"/[lang]/property/[id]">): Promise<Metadata> {
  const { lang, id } = await params;
  if (!isLanguage(lang)) return {};
  const property = await find(id, lang);
  if (!property || property.movedTo) return { robots: { index: false } };
  return pageData(about(property, lang));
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
      <PropertyView
        property={property}
        lang={lang}
        history={history}
        distances={distances}
        save={<Save lang={lang} id={property.id} saved={property.saved} />}
        compare={<Compare lang={lang} id={property.id} />}
        share={<Share lang={lang} {...sharedAs(property, lang)} />}
        live={<LiveNote lang={lang} id={property.id} />}
        gallery={<Gallery media={property.media} title={titleOf(property, lang)} lang={lang} />}
        map={<PropertyMap lang={lang} {...mapOf(property, lang)} />}
        mine={<MyPlace lang={lang} id={property.id} />}
        record={<LandRecord lang={lang} id={property.id} />}
        {...Object.fromEntries(
          property.sellers.map(({ offerId, sellerId, name }, index) => [
            `contact${index}`,
            <Contact key={offerId} lang={lang} offerId={offerId} sellerId={sellerId} name={name} />,
          ]),
        )}
      />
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
