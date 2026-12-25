import type { Metadata } from "next";
import dynamic from "next/dynamic";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { ComponentType } from "react";
import { Page } from "@/components/page";
import ui from "@/components/ui.module.css";
import { load } from "@/lib/server-api";
import { isLanguage, type Language } from "@/lib/site";
import { pick } from "@/lib/text";

export interface SectionProps {
  lang: Language;
  id: string;
}

const SECTIONS: Record<
  string,
  {
    name: [string, string];
    view: ComponentType<SectionProps>;
    one?: ComponentType<SectionProps>;
    /** Shown while this part of the site is switched on. */
    needs?: "offices" | "leads";
    /** Reached from the page of the office, not from the row of tabs. */
    within?: "office";
  }
> = {
  "": { name: ["Notices", "सूचनाएँ"], view: dynamic(() => import("../sections/notices").then((m) => m.Notices)) },
  offers: {
    name: ["My offers", "मेरे प्रस्ताव"],
    view: dynamic(() => import("../sections/offers").then((m) => m.Offers)),
    one: dynamic(() => import("../sections/offer").then((m) => m.Offer)),
  },
  messages: {
    name: ["Messages", "संदेश"],
    view: dynamic(() => import("../sections/messages").then((m) => m.Messages)),
    one: dynamic(() => import("../sections/chat").then((m) => m.Chat)),
  },
  leads: {
    name: ["Enquiries", "पूछताछ"],
    needs: "leads",
    view: dynamic(() => import("../sections/leads").then((m) => m.Leads)),
  },
  visits: { name: ["Visits", "विज़िट"], view: dynamic(() => import("../sections/visits").then((m) => m.Visits)) },
  saved: { name: ["Saved", "सहेजी हुई"], view: dynamic(() => import("../sections/saved").then((m) => m.Saved)) },
  requests: {
    name: ["Broker requests", "ब्रोकर के अनुरोध"],
    view: dynamic(() => import("../sections/requests").then((m) => m.Requests)),
  },
  reports: {
    name: ["Reports", "शिकायतें"],
    view: dynamic(() => import("../sections/reports").then((m) => m.Reports)),
    one: dynamic(() => import("../sections/reports").then((m) => m.OneReport)),
  },
  experts: {
    name: ["Lawyers and surveyors", "वकील और सर्वेयर"],
    view: dynamic(() => import("../sections/experts").then((m) => m.Experts)),
  },
  payments: {
    name: ["Plans and payments", "प्लान और भुगतान"],
    view: dynamic(() => import("../sections/payments").then((m) => m.Payments)),
  },
  office: {
    name: ["Office", "दफ़्तर"],
    needs: "offices",
    view: dynamic(() => import("../sections/team").then((m) => m.Team)),
  },
  import: {
    name: ["Many listings at once", "एक साथ कई प्रस्ताव"],
    within: "office",
    view: dynamic(() => import("../sections/bulk").then((m) => m.Bulk)),
    one: dynamic(() => import("../sections/bulk").then((m) => m.OneImport)),
  },
  partners: {
    name: ["Own programs", "अपने प्रोग्राम"],
    within: "office",
    view: dynamic(() => import("../sections/partners").then((m) => m.Partners)),
  },
  settings: { name: ["Settings", "सेटिंग"], view: dynamic(() => import("../sections/settings").then((m) => m.Settings)) },
};

export async function generateMetadata({ params }: PageProps<"/[lang]/account/[[...path]]">): Promise<Metadata> {
  const { lang, path } = await params;
  const section = SECTIONS[path?.[0] ?? ""];
  if (!isLanguage(lang) || !section) return {};
  return { title: section.name[lang === "hi" ? 1 : 0], robots: { index: false } };
}

export default async function Account({ params }: PageProps<"/[lang]/account/[[...path]]">) {
  const { lang, path = [] } = await params;
  const [name = "", id = ""] = path;
  const section = Object.hasOwn(SECTIONS, name) ? SECTIONS[name] : undefined;
  const View = id ? section?.one : section?.view;
  if (!isLanguage(lang) || !section || !View || path.length > 2) notFound();
  const here = ["account", ...path].join("/");
  if (!(await cookies()).has("signed_in")) redirect(`/${lang}/sign-in?next=${encodeURIComponent(`/${lang}/${here}`)}`);
  const t = pick(lang);
  const [features, experts] = await Promise.all([
    load<{ platformFee: boolean; advertising: boolean; offices: boolean; leads: boolean }>("/features", lang).catch(
      () => null,
    ),
    load<{ states: string[] }>("/professionals", lang).catch(() => null),
  ]);
  const paid = features?.platformFee || features?.advertising;
  const shown = (key: string) => {
    const { needs, within } = SECTIONS[key]!;
    if (key === name) return true;
    if (needs) return features?.[needs];
    if (key === "payments") return paid;
    return !within && (key !== "experts" || experts?.states.length);
  };
  return (
    <Page lang={lang} path={`/${here}`}>
      <nav className={ui.tabs} aria-label={t("My account", "मेरा खाता")}>
        {Object.entries(SECTIONS)
          .filter(([key]) => shown(key))
          .map(([key, item]) => (
            <a key={key} href={`/${lang}/account${key && `/${key}`}`} aria-current={key === name ? "page" : undefined}>
              {t(...item.name)}
            </a>
          ))}
      </nav>
      <View lang={lang} id={id} />
    </Page>
  );
}
