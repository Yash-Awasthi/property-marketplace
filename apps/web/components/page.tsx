import type { ReactNode } from "react";
import { COPY } from "@/lib/copy";
import type { Language } from "@/lib/site";
import { Footer, Header } from "./chrome";
import ui from "./ui.module.css";

export function Page({
  lang,
  path,
  narrow,
  children,
}: {
  lang: Language;
  path: string;
  narrow?: boolean;
  children: ReactNode;
}) {
  const copy = COPY[lang];
  return (
    <>
      <Header copy={copy} lang={lang} path={path} />
      <main id="content" className={`${ui.page} ${narrow ? ui.narrow : ""}`}>
        {children}
      </main>
      <Footer copy={copy} lang={lang} />
    </>
  );
}
