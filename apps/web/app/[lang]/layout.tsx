import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { preload } from "react-dom";
import { FaultWatch } from "@/components/fault-watch";
import { InstallHint } from "@/components/install-hint";
import { Ringer } from "@/components/ringer";
import { COPY } from "@/lib/copy";
import { isLanguage, LANGUAGES, type Language, SITE_NAME } from "@/lib/site";
import "../globals.css";

const FONTS: Record<Language, string[]> = {
  en: ["anek-latin-1"],
  hi: ["anek-devanagari-650-1", "anek-devanagari-400-1", "anek-latin-1"],
};

export const generateStaticParams = () => LANGUAGES.map((lang) => ({ lang }));

export const viewport: Viewport = { themeColor: "#dcebef" };

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLanguage(lang)) return {};
  const copy = COPY[lang];
  return {
    title: { default: `${SITE_NAME}: ${copy.title}`, template: `%s | ${SITE_NAME}` },
    description: copy.description,
    manifest: `/${lang}/site.webmanifest`,
    appleWebApp: { title: SITE_NAME, statusBarStyle: "default" },
    icons: { apple: "/icons/apple-180.png" },
  };
}

export default async function Layout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  // The page policy gives every visit its own number, so no page can be made ahead.
  await connection();
  for (const font of FONTS[lang]) {
    preload(`/fonts/${font}.woff2`, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  }
  return (
    <html lang={lang} data-site={SITE_NAME}>
      <body>
        <FaultWatch />
        {children}
        <InstallHint lang={lang} />
        <Ringer lang={lang} />
      </body>
    </html>
  );
}
