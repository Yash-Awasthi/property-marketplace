import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Footer, Header } from "@/components/chrome";
import styles from "@/components/message.module.css";
import { COPY, type Copy } from "@/lib/copy";
import { isLanguage } from "@/lib/site";

export async function generateMetadata({ params }: PageProps<"/[lang]/search">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? { title: COPY[lang].searchPage.title, robots: { index: false } } : {};
}

function describe(copy: Copy, query: Record<string, string | string[] | undefined>): string {
  const { search } = copy;
  const type = typeof query.type === "string" && Object.hasOwn(search.types, query.type) ? query.type : "any";
  const place = typeof query.place === "string" ? query.place.trim().slice(0, 80) : "";
  return [query.intent === "rent" ? search.rent : search.buy, search.types[type as keyof typeof search.types], place]
    .filter(Boolean)
    .join(", ");
}

export default async function Search({ params, searchParams }: PageProps<"/[lang]/search">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const copy = COPY[lang];
  return (
    <>
      <Header copy={copy} lang={lang} path="/search" />
      <main id="content" className={styles.message}>
        <h1>{copy.searchPage.heading}</h1>
        <p>{copy.searchPage.body}</p>
        <p>
          <strong>{copy.searchPage.you}:</strong> {describe(copy, await searchParams)}
        </p>
        <a href={`/${lang}`}>{copy.searchPage.back}</a>
      </main>
      <Footer copy={copy} />
    </>
  );
}
