import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Footer, Header } from "@/components/chrome";
import styles from "@/components/message.module.css";
import { COPY } from "@/lib/copy";
import { isLanguage } from "@/lib/site";

export async function generateMetadata({ params }: PageProps<"/[lang]/list">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? { title: COPY[lang].listPage.title } : {};
}

export default async function List({ params }: PageProps<"/[lang]/list">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const copy = COPY[lang];
  return (
    <>
      <Header copy={copy} lang={lang} path="/list" />
      <main id="content" className={styles.message}>
        <h1>{copy.listPage.heading}</h1>
        <p>{copy.listPage.body}</p>
        <ul>
          {copy.listPage.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <a href={`/${lang}`}>{copy.listPage.back}</a>
      </main>
      <Footer copy={copy} />
    </>
  );
}
