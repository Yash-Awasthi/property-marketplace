import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { Page } from "@/components/page";
import { ApiError } from "@/lib/api";
import { pageData } from "@/lib/page-data";
import { idAtEnd } from "@/lib/paths";
import { loadOrNull } from "@/lib/server-api";
import { isLanguage, type Language } from "@/lib/site";
import type { Project } from "./shown";
import { about, ProjectView } from "./view";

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
  return pageData(about(lang, project));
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
    </Page>
  );
}
