"use client";

import type { ReactNode } from "react";
import { Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import { dayTime, money } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { Me } from "@/lib/types";
import { Audit, StateRules, Switches } from "./admin";
import { Decide } from "./decide";
import { Incidents, Orders, SecurityLog } from "./duties";
import { LandRecordForm, Merges, People, Plans, Professionals } from "./more";
import { ApprovalRow } from "./queues/approvals";
import { AuthorityRow } from "./queues/authority";
import { AppealRow, Complaint, ComplaintRow, Facts, type Row } from "./queues/complaints";
import { CorrectionRow } from "./queues/corrections";
import { IdentityRow } from "./queues/identity";
import { LiveVideoRow } from "./queues/live-video";
import { MatchRow } from "./queues/matches";
import { OfferRow } from "./queues/offers";
import { PaperRow } from "./queues/papers";
import { SignalRow } from "./queues/signals";
import { VisitRow } from "./queues/visits";

export function Console({ lang, name, id }: { lang: Language; name: string; id: string }) {
  const t = pick(lang);
  const me = useLoad<Me>("/me");
  const queues = useLoad<{ items: { name: string; waiting: number }[] }>("/staff/queues");
  if (queues.error?.code === "PASSKEY_NEEDED") {
    return (
      <>
        <h1>{t("Staff work", "कर्मचारी का काम")}</h1>
        <p className={ui.lead}>{queues.error.message}</p>
        <p className={ui.row}>
          <a className={ui.button} href={`/${lang}/account/settings`}>
            {t("Open settings", "सेटिंग खोलें")}
          </a>
          <a href={`/${lang}/sign-in?next=/${lang}/staff`}>{t("Sign in with a passkey", "पासकी से साइन इन करें")}</a>
        </p>
      </>
    );
  }
  if (!me.data || !queues.data) return <Waiting error={me.error ?? queues.error} lang={lang} retry={queues.reload} />;
  const admin = me.data.roles.includes("admin");
  const names: Record<string, string> = {
    complaints: t("Reports", "शिकायतें"),
    appeals: t("Appeals", "अपीलें"),
    offers: t("Offers", "प्रस्ताव"),
    matches: t("Same property?", "एक ही संपत्ति?"),
    verifications: t("Identity and registration", "पहचान और पंजीकरण"),
    authority: t("Right to offer", "बेचने का अधिकार"),
    papers: t("Checklist papers", "सूची के कागज़"),
    signals: t("Unusual behaviour", "असामान्य व्यवहार"),
    "live-video": t("Live video", "लाइव वीडियो"),
    "site-visits": t("Site visits", "मौके की विज़िट"),
    corrections: t("Corrections", "सुधार"),
    approvals: t("Second approval", "दूसरी मंज़ूरी"),
    "data-requests": t("Data requests", "डेटा अनुरोध"),
    campaigns: t("Campaigns", "विज्ञापन अभियान"),
  };
  const waiting = new Map(queues.data.items.map((item) => [item.name, item.waiting]));
  const tools: Record<string, [string, ReactNode]> = {
    ...((admin || me.data.roles.includes("reviewer")) && {
      "land-record": [t("Land record", "भूमि रिकॉर्ड"), <LandRecordForm key="land-record" lang={lang} />],
      orders: [t("Legal orders", "कानूनी आदेश"), <Orders key="orders" lang={lang} />],
      joined: [t("Joined properties", "जोड़ी गई संपत्तियाँ"), <Merges key="joined" lang={lang} />],
    }),
    people: [t("People", "लोग"), <People key="people" lang={lang} admin={admin} />],
    ...(admin && {
      professionals: [t("Lawyers and surveyors", "वकील और सर्वेयर"), <Professionals key="professionals" lang={lang} />],
      plans: [t("Plans", "प्लान"), <Plans key="plans" lang={lang} />],
      rules: [t("State rules", "राज्य के नियम"), <StateRules key="rules" lang={lang} />],
      incidents: [t("Incidents", "घटनाएँ"), <Incidents key="incidents" lang={lang} />],
      "security-log": [t("Security log", "सुरक्षा लेखा"), <SecurityLog key="security-log" lang={lang} />],
      audit: [t("Audit", "लेखा"), <Audit key="audit" lang={lang} />],
      switches: [t("Switches", "स्विच"), <Switches key="switches" lang={lang} />],
    }),
  };
  const open: [string, string][] = [
    ...Object.entries(names).filter(([key]) => waiting.has(key) && (key !== "campaigns" || waiting.get(key))),
    ...Object.entries(tools).map(([key, [label]]): [string, string] => [key, label]),
  ];
  const current = name || open.find(([key]) => waiting.get(key))?.[0] || open[0]?.[0] || "";

  return (
    <>
      <nav className={ui.tabs} aria-label={t("Work queues", "काम की सूची")}>
        {open.map(([key, label]) => (
          <a key={key} href={`/${lang}/staff/${key}`} aria-current={key === current ? "page" : undefined}>
            {label}
            {waiting.get(key) ? ` (${waiting.get(key)}${waiting.get(key) === 50 ? "+" : ""})` : ""}
          </a>
        ))}
      </nav>
      <h1>{Object.fromEntries(open)[current]}</h1>
      <div className={ui.section}>
        {tools[current]?.[1]}
        {current === "complaints" && id ? (
          <Complaint lang={lang} number={id} />
        ) : (
          waiting.has(current) && (
            <Queue key={current} lang={lang} name={current} myId={me.data.id} changed={queues.reload} />
          )
        )}
      </div>
    </>
  );
}

function Queue({ lang, name, myId, changed }: { lang: Language; name: string; myId: string; changed: () => void }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Row[] }>(`/staff/queues/${name}`);
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const done = () => {
    reload();
    changed();
  };
  return (
    <>
      {data.items.length === 0 && <p>{t("Nothing is waiting here.", "यहाँ कुछ बाकी नहीं है।")}</p>}
      <ul className={ui.items}>
        {data.items.map((row) => (
          <li key={`${row.id ?? row.offerId ?? row.number}${row.kind ?? ""}`}>
            <QueueRow lang={lang} name={name} row={row} myId={myId} done={done} />
            <p className={ui.help}>
              {t("Waiting since", "कब से बाकी")} {dayTime(row.since, lang)}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}

function QueueRow({
  lang,
  name,
  row,
  myId,
  done,
}: {
  lang: Language;
  name: string;
  row: Row;
  myId: string;
  done: () => void;
}) {
  const t = pick(lang);
  if (name === "offers") return <OfferRow lang={lang} row={row} done={done} />;
  if (name === "matches") return <MatchRow lang={lang} row={row} done={done} />;
  if (name === "verifications") return <IdentityRow lang={lang} row={row} done={done} />;
  if (name === "authority") return <AuthorityRow lang={lang} row={row} done={done} />;
  if (name === "papers") return <PaperRow lang={lang} row={row} done={done} />;
  if (name === "signals") return <SignalRow lang={lang} row={row} done={done} />;
  if (name === "corrections") return <CorrectionRow lang={lang} row={row} done={done} />;
  if (name === "live-video") return <LiveVideoRow lang={lang} row={row} done={done} />;
  if (name === "site-visits") return <VisitRow lang={lang} row={row} done={done} />;
  if (name === "complaints") return <ComplaintRow lang={lang} row={row} />;
  if (name === "appeals") return <AppealRow lang={lang} row={row} done={done} myId={myId} />;
  if (name === "campaigns") {
    return (
      <>
        <h2>{row.typedAddress}</h2>
        <Facts
          rows={[
            [t("Seller", "विक्रेता"), row.seller],
            [t("Budget", "बजट"), money(row.budgetPaise, lang)],
            [t("Text", "विवरण"), row.description],
            [t("Project", "प्रोजेक्ट"), row.isProject && t("Needs a RERA number", "रेरा नंबर ज़रूरी")],
          ]}
        />
        <Decide
          lang={lang}
          path={`/staff/campaigns/${row.id}/decision`}
          done={done}
          choices={[
            { label: t("Run it", "चलाएँ"), body: { approve: true } },
            { label: t("Refuse", "मना करें"), body: { approve: false }, danger: true },
          ]}
        />
      </>
    );
  }
  if (name === "approvals") return <ApprovalRow lang={lang} row={row} done={done} myId={myId} />;
  return (
    <>
      <h2>{row.kind}</h2>
      <Facts
        rows={[
          [t("Account", "खाता"), row.accountId],
          [t("Details", "जानकारी"), row.details?.text],
          [t("Due", "अंतिम तारीख"), row.dueAt && dayTime(row.dueAt, lang)],
        ]}
      />
      <Decide
        lang={lang}
        path={`/staff/data-requests/${row.id}/complete`}
        done={done}
        choices={[{ label: t("Done", "पूरा हुआ"), body: {} }]}
      />
    </>
  );
}
