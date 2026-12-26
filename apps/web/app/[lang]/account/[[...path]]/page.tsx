import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Page } from "@/components/page";
import { load } from "@/lib/server-api";
import { isLanguage } from "@/lib/site";
import { Section } from "../section";
import { tabOf } from "../tabs";
import { AccountView, type Offered } from "../view";

export async function generateMetadata({ params }: PageProps<"/[lang]/account/[[...path]]">): Promise<Metadata> {
  const { lang, path } = await params;
  const tab = tabOf(path ?? []);
  if (!isLanguage(lang) || !tab) return {};
  return { title: tab.name[lang === "hi" ? 1 : 0], robots: { index: false } };
}

export default async function Account({ params }: PageProps<"/[lang]/account/[[...path]]">) {
  const { lang, path = [] } = await params;
  const [name = "", id = ""] = path;
  if (!isLanguage(lang) || !tabOf(path)) notFound();
  const here = ["account", ...path].join("/");
  if (!(await cookies()).has("signed_in")) redirect(`/${lang}/sign-in?next=${encodeURIComponent(`/${lang}/${here}`)}`);
  const [features, experts] = await Promise.all([
    load<Offered["features"]>("/features", lang).catch(() => null),
    load<Offered["experts"]>("/professionals", lang).catch(() => null),
  ]);
  return (
    <Page lang={lang} path={`/${here}`}>
      <AccountView
        lang={lang}
        name={name}
        features={features}
        experts={experts}
        section={<Section lang={lang} name={name} id={id} />}
      />
    </Page>
  );
}
