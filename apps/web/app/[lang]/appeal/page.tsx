import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import ui from "@/components/ui.module.css";
import { isLanguage } from "@/lib/site";
import { pick } from "@/lib/text";
import { AppealPanel } from "../report/forms";

export async function generateMetadata({ params }: PageProps<"/[lang]/appeal">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? { title: pick(lang)("Appeal", "अपील"), robots: { index: false } } : {};
}

export default async function Appeal({ params }: PageProps<"/[lang]/appeal">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const t = pick(lang);
  return (
    <Page lang={lang} path="/appeal" narrow>
      <h1>{t("Appeal", "अपील")}</h1>
      <p className={ui.lead}>
        {t(
          "A person who did not make the decision reads your appeal.",
          "आपकी अपील वह व्यक्ति पढ़ता है जिसने फ़ैसला नहीं लिया था।",
        )}
      </p>
      <AppealPanel lang={lang} />
    </Page>
  );
}
