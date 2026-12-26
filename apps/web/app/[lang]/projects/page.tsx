import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { pageData } from "@/lib/page-data";
import { load } from "@/lib/server-api";
import { isLanguage } from "@/lib/site";
import type { ProjectCard } from "@/lib/types";

import { about, askedOf, ProjectsView } from "./view";
export async function generateMetadata({ params, searchParams }: PageProps<"/[lang]/projects">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLanguage(lang)) return {};
  const plain = !Object.keys(await searchParams).length;
  return pageData(about(lang, plain));
}

export default async function ProjectsPage({ params, searchParams }: PageProps<"/[lang]/projects">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const asked = askedOf(await searchParams, lang);
  const { ready, after, href } = asked;
  const data = await load<{ items: ProjectCard[]; more: boolean }>(
    href(ready, after).slice(lang.length + 1),
    lang,
  ).catch(() => null);
  return (
    <Page lang={lang} path="/projects">
      <ProjectsView lang={lang} asked={asked} data={data} />
    </Page>
  );
}
