import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { isLanguage } from "@/lib/site";
import { pick } from "@/lib/text";
import { SignIn } from "./sign-in";

export async function generateMetadata({ params }: PageProps<"/[lang]/sign-in">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? { title: pick(lang)("Sign in", "साइन इन") } : {};
}

export default async function SignInPage({ params, searchParams }: PageProps<"/[lang]/sign-in">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const { next } = await searchParams;
  // Only a path on this site. "//other.example" and "/\other.example" would leave it. The language may
  // have been changed on this page, and the reader goes on in that one.
  const safe =
    typeof next === "string" && /^\/(?:en|hi)(?:\/[\w\-/]*)?(?:\?[\w\-=&%.,;+]*)?$/.test(next)
      ? next.replace(/^\/(?:en|hi)/, `/${lang}`)
      : `/${lang}/account`;
  // The settings the server reads. The page is made for each visit, so they are those of now.
  const ways = { phone: process.env.SMS_PROVIDER !== "off", email: process.env.EMAIL_PROVIDER !== "off" };
  return (
    <Page lang={lang} path="/sign-in" narrow>
      <SignIn
        lang={lang}
        next={safe}
        ways={ways}
        development={process.env.API_DEVELOPMENT === "1" || process.env.NODE_ENV === "development"}
      />
    </Page>
  );
}
