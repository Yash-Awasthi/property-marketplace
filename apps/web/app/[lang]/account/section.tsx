"use client";

import "@/lib/hold";
import type { ComponentType } from "react";
import { Guard } from "@/components/guard";
import { NoticeFirst } from "@/components/privacy-notice";
import dynamic from "@/lib/dynamic";
import type { Language } from "@/lib/site";

export interface SectionProps {
  lang: Language;
  id: string;
}
type Part = ComponentType<SectionProps>;

const PARTS: Record<string, { view: Part; one?: Part }> = {
  "": { view: dynamic(() => import("./sections/notices").then((m) => m.Notices)) },
  offers: {
    view: dynamic(() => import("./sections/offers").then((m) => m.Offers)),
    one: dynamic(() => import("./sections/offer").then((m) => m.Offer)),
  },
  claim: {
    view: dynamic(() => import("./sections/offers").then((m) => m.Offers)),
    one: dynamic(() => import("./sections/claim").then((m) => m.Claim)),
  },
  messages: {
    view: dynamic(() => import("./sections/messages").then((m) => m.Messages)),
    one: dynamic(() => import("./sections/chat").then((m) => m.Chat)),
  },
  leads: { view: dynamic(() => import("./sections/leads").then((m) => m.Leads)) },
  visits: { view: dynamic(() => import("./sections/visits").then((m) => m.Visits)) },
  deals: { view: dynamic(() => import("./sections/deals").then((m) => m.Deals)) },
  saved: { view: dynamic(() => import("./sections/saved").then((m) => m.Saved)) },
  requests: { view: dynamic(() => import("./sections/requests").then((m) => m.Requests)) },
  reports: {
    view: dynamic(() => import("./sections/reports").then((m) => m.Reports)),
    one: dynamic(() => import("./sections/reports").then((m) => m.OneReport)),
  },
  places: { view: dynamic(() => import("./sections/places").then((m) => m.Places)) },
  business: { view: dynamic(() => import("./sections/business").then((m) => m.BusinessAdverts)) },
  care: {
    view: dynamic(() => import("./sections/care").then((m) => m.Care)),
    one: dynamic(() => import("./sections/care").then((m) => m.OneQuestion)),
  },
  experts: { view: dynamic(() => import("./sections/experts").then((m) => m.Experts)) },
  payments: { view: dynamic(() => import("./sections/payments").then((m) => m.Payments)) },
  office: { view: dynamic(() => import("./sections/team").then((m) => m.Team)) },
  import: {
    view: dynamic(() => import("./sections/bulk").then((m) => m.Bulk)),
    one: dynamic(() => import("./sections/bulk").then((m) => m.OneImport)),
  },
  partners: { view: dynamic(() => import("./sections/partners").then((m) => m.Partners)) },
  settings: { view: dynamic(() => import("./sections/settings").then((m) => m.Settings)) },
};

/** What a tab of the account shows. */
export function Section({ name, ...props }: SectionProps & { name: string }) {
  const parts = PARTS[name]!;
  const Shown = props.id ? parts.one! : parts.view;
  const shown = <Shown {...props} />;
  return (
    <Guard lang={props.lang}>
      {/* The settings hold the copy of the data, the deletion and the signing out. */}
      {name === "settings" ? shown : <NoticeFirst lang={props.lang}>{shown}</NoticeFirst>}
    </Guard>
  );
}
