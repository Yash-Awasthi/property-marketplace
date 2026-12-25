import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { JsonLd } from "@/components/json-ld";
import { Page } from "@/components/page";
import { ApiError } from "@/lib/api";
import { pageData, pageUrl } from "@/lib/page-data";
import { districtName, idAtEnd } from "@/lib/paths";
import { loadOrNull } from "@/lib/server-api";
import { isLanguage, type Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { Project } from "./shown";
import { ProjectView, placeOf } from "./view";

/** Null when there is no project page: the property page answers then. */
const find = cache((id: string, lang: Language) =>
  loadOrNull<Project>(`/projects/${id}`, lang).catch((error: unknown) => {
    if (error instanceof ApiError && error.code === "SWITCHED_OFF") return null;
    throw error;
  }),
);

export async function generateMetadata({ params }: PageProps<"/[lang]/projects/[id]">): Promise<Metadata> {
  const { lang, id } = await params;
  const known = idAtEnd(id);
  if (!isLanguage(lang) || !known) return {};
  const project = await find(known, lang);
  if (!project || project.movedTo) return { robots: { index: false } };
  const where = `${placeOf(project, lang)}, ${districtName(lang, project)}`;
  return pageData({
    lang,
    path: `/projects/${project.id}`,
    title: `${project.name}, ${placeOf(project, lang)}`,
    description: pick(lang)(
      `${project.name}, a project in ${where}. Unit types, prices with their dates, building work and RERA registrations.`,
      `${project.name}, ${where} में एक प्रोजेक्ट। यूनिट के प्रकार, तारीख के साथ कीमतें, निर्माण कार्य और रेरा पंजीकरण।`,
    ),
    index: !project.demonstration,
    picture: { property: project.id },
  });
}

export default async function ProjectPage({ params }: PageProps<"/[lang]/projects/[id]">) {
  const { lang, id } = await params;
  const known = idAtEnd(id);
  if (!isLanguage(lang) || !known) notFound();
  const project = await find(known, lang);
  if (!project) redirect(`/${lang}/property/${known}`);
  if (project.movedTo) redirect(`/${lang}/projects/${project.movedTo}`);
  return (
    <Page lang={lang} path={`/projects/${project.id}`}>
      <ProjectView project={project} lang={lang} />
      {!project.demonstration && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "ApartmentComplex",
            name: project.name,
            url: pageUrl(lang, `/projects/${project.id}`),
            address: {
              "@type": "PostalAddress",
              streetAddress: project.typedAddress,
              addressLocality: placeOf(project, lang),
              addressCountry: "IN",
            },
          }}
        />
      )}
    </Page>
  );
}
