import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Page } from "@/components/page";
import { isLanguage } from "@/lib/site";
import { pick } from "@/lib/text";
import { Console } from "../console";

export async function generateMetadata({ params }: PageProps<"/[lang]/staff/[[...path]]">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? { title: pick(lang)("Staff work", "कर्मचारी का काम"), robots: { index: false } } : {};
}

export default async function Staff({ params }: PageProps<"/[lang]/staff/[[...path]]">) {
  const { lang, path = [] } = await params;
  if (!isLanguage(lang) || path.length > 2) notFound();
  const here = ["staff", ...path].join("/");
  if (!(await cookies()).has("signed_in")) redirect(`/${lang}/sign-in?next=${encodeURIComponent(`/${lang}/${here}`)}`);
  return (
    <Page lang={lang} path={`/${here}`}>
      <Console lang={lang} name={path[0] ?? ""} id={path[1] ?? ""} />
    </Page>
  );
}
