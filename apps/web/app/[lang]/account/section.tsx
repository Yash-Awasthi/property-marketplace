"use client";

import "@/lib/hold";
import { type ComponentType, useEffect } from "react";
import { WithAnswers } from "@/components/answers";
import { Bones } from "@/components/bones";
import { Guard } from "@/components/guard";
import { NoticeFirst } from "@/components/privacy-notice";
import dynamic from "@/lib/dynamic";
import type { Language } from "@/lib/site";
import { type Tab, useTab } from "@/lib/tabs";
import { isThrifty } from "@/lib/thrifty";
import { TABS } from "./tabs";

export interface SectionProps {
  lang: Language;
  id: string;
}
type Part = ComponentType<SectionProps> & { load: () => Promise<unknown> };
const part = (load: () => Promise<ComponentType<SectionProps>>): Part => dynamic(load, { meanwhile: <Bones /> });

const PARTS: Record<string, { view: Part; one?: Part }> = {
  "": { view: part(() => import("./sections/notices").then((m) => m.Notices)) },
  offers: {
    view: part(() => import("./sections/offers").then((m) => m.Offers)),
    one: part(() => import("./sections/offer").then((m) => m.Offer)),
  },
  claim: {
    view: part(() => import("./sections/offers").then((m) => m.Offers)),
    one: part(() => import("./sections/claim").then((m) => m.Claim)),
  },
  messages: {
    view: part(() => import("./sections/messages").then((m) => m.Messages)),
    one: part(() => import("./sections/chat").then((m) => m.Chat)),
  },
  leads: { view: part(() => import("./sections/leads").then((m) => m.Leads)) },
  visits: { view: part(() => import("./sections/visits").then((m) => m.Visits)) },
  deals: { view: part(() => import("./sections/deals").then((m) => m.Deals)) },
  saved: { view: part(() => import("./sections/saved").then((m) => m.Saved)) },
  requests: { view: part(() => import("./sections/requests").then((m) => m.Requests)) },
  reports: {
    view: part(() => import("./sections/reports").then((m) => m.Reports)),
    one: part(() => import("./sections/reports").then((m) => m.OneReport)),
  },
  places: { view: part(() => import("./sections/places").then((m) => m.Places)) },
  business: { view: part(() => import("./sections/business").then((m) => m.BusinessAdverts)) },
  care: {
    view: part(() => import("./sections/care").then((m) => m.Care)),
    one: part(() => import("./sections/care").then((m) => m.OneQuestion)),
  },
  experts: { view: part(() => import("./sections/experts").then((m) => m.Experts)) },
  payments: { view: part(() => import("./sections/payments").then((m) => m.Payments)) },
  office: { view: part(() => import("./sections/team").then((m) => m.Team)) },
  import: {
    view: part(() => import("./sections/bulk").then((m) => m.Bulk)),
    one: part(() => import("./sections/bulk").then((m) => m.OneImport)),
  },
  partners: { view: part(() => import("./sections/partners").then((m) => m.Partners)) },
  settings: { view: part(() => import("./sections/settings").then((m) => m.Settings)) },
};

interface Here extends Tab {
  lang: Language;
}

const menu = () => [...document.querySelectorAll<HTMLAnchorElement>("nav[data-tabs] a")];
const linkOf = (name: string, lang: Language) =>
  menu().find((link) => link.pathname === `/${lang}/account${name && `/${name}`}`);

/** The menu beside it is plain HTML from the server. */
function opened(name: string, lang: Language) {
  const now = linkOf(name, lang);
  for (const link of menu()) link.ariaCurrent = link === now ? "page" : null;
  const all = document.querySelector<HTMLInputElement>("nav[data-tabs] input");
  if (all) all.checked = false;
  document.title = `${TABS[name]!.name[lang === "hi" ? 1 : 0]} | ${document.documentElement.dataset.site}`;
}

/**
 * What a tab of the account shows. `ready` is awaited by the server and by src/start-part.ts: the page brings the forms
 * of a tab with it, and until their code is here a press must count as one that came too early (src/early.ts).
 */
export const Section = Object.assign(
  ({ answers, ...first }: Here & { answers?: string }) => (
    <WithAnswers answers={answers}>
      <Tabs {...first} />
    </WithAnswers>
  ),
  { ready: ({ name, id }: Tab) => (id ? PARTS[name]?.one : PARTS[name]?.view)?.load() },
);

/** The menu changes with some tabs, and a chat has the page for itself. Those come as a page of their own. */
const alone = ({ name, id }: Tab) => Boolean(TABS[name]?.within || (name === "messages" && id));

export function Tabs({ lang, ...first }: Here) {
  const { name, id } = useTab(
    `/${lang}/account`,
    first,
    (next) => !alone(first) && Boolean(PARTS[next] && linkOf(next, lang)),
    (next) => opened(next, lang),
    (next) => PARTS[next]?.view.load(),
  );
  // Small files, one after the other once the page is quiet, so that a tab waits only for its answers.
  useEffect(() => {
    if (isThrifty()) return;
    const timer = setTimeout(async () => {
      for (const link of menu()) {
        const tab = PARTS[link.pathname.split("/")[3] ?? ""];
        await tab?.view.load().catch(() => {});
      }
    }, 2500);
    return () => clearTimeout(timer);
  }, []);
  const parts = PARTS[name]!;
  const Shown = id ? parts.one! : parts.view;
  const shown = <Shown key={name} lang={lang} id={id} />;
  return (
    <Guard key={name} lang={lang}>
      {/* The settings hold the copy of the data, the deletion and the signing out. */}
      {name === "settings" ? shown : <NoticeFirst lang={lang}>{shown}</NoticeFirst>}
    </Guard>
  );
}
