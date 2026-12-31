"use client";

import { type ReactNode, useMemo, useState } from "react";
import account from "@/app/[lang]/account/account.module.css";
import { WithAnswers } from "@/components/answers";
import { Badge, Problem, Waiting } from "@/components/forms";
import { Guard } from "@/components/guard";
import { Nothing } from "@/components/nothing";
import { Player } from "@/components/player";
import { NoticeFirst } from "@/components/privacy-notice";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { advertPicture } from "@/lib/advert-picture";
import { api } from "@/lib/api";
import { dayTime, money } from "@/lib/format";
import type { Language } from "@/lib/site";
import { useTab } from "@/lib/tabs";
import { pick, statusName } from "@/lib/text";
import type { Me, Page } from "@/lib/types";
import { Audit, StateRules, Switches } from "./admin";
import { Around, Decide } from "./decide";
import { DataRequestRow, Incidents, Orders, SecurityLog } from "./duties";
import { ListingFees } from "./listing-fees";
import { Money } from "./money";
import { LandDifferenceRow, LandRecordForm, Merges, People, Professionals } from "./more";
import { Numbers } from "./numbers";
import { groupsOf, Overview, PanelMenu } from "./panel";
import { PlaceImports } from "./places";
import { ApprovalRow } from "./queues/approvals";
import { AuthorityRow } from "./queues/authority";
import { BusinessRow } from "./queues/businesses";
import { CareRow } from "./queues/care";
import { AppealRow, Complaint, ComplaintRow, Facts, type Row } from "./queues/complaints";
import { CorrectionRow } from "./queues/corrections";
import { FeeCallRow } from "./queues/fee-calls";
import { FeedbackRow } from "./queues/feedback";
import { HeldRow } from "./queues/held-messages";
import { IdentityRow, RegistrationRow, SampleRow } from "./queues/identity";
import { ListingRow, TextRow } from "./queues/listings";
import { LiveVideoRow } from "./queues/live-video";
import { MatchRow } from "./queues/matches";
import { OfferRow } from "./queues/offers";
import { PaperRow } from "./queues/papers";
import { Pictures } from "./queues/pictures";
import { PlaceReviewRow } from "./queues/place-reviews";
import { SignalReview, SignalRow } from "./queues/signals";
import { DisputedVisits, VisitRow } from "./queues/visits";
import styles from "./staff.module.css";
import { TopPlaces } from "./top-places";
import { propertyPath, Workspace } from "./workspace";

interface Asked {
  lang: Language;
  name: string;
  id: string;
}

export const Console = ({ answers, ...props }: Asked & { answers?: string }) => (
  <WithAnswers answers={answers}>
    <Desk {...props} />
  </WithAnswers>
);

export const Desk = (props: Asked) => (
  <Guard lang={props.lang}>
    <NoticeFirst lang={props.lang}>
      <Work {...props} />
    </NoticeFirst>
  </Guard>
);

const anyTab = () => true;
const nothing = () => {};

function Work({ lang, ...first }: Asked) {
  const t = pick(lang);
  const { name, id } = useTab(`/${lang}/staff`, first, anyTab, nothing);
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
  if (!me.data || !queues.data) {
    const retry = () => {
      me.reload();
      queues.reload();
    };
    return <Waiting error={me.error ?? queues.error} lang={lang} retry={retry} />;
  }
  const admin = me.data.roles.includes("admin");
  const reviewer = admin || me.data.roles.includes("reviewer");
  const names: Record<string, string> = {
    complaints: t("Reports", "शिकायतें"),
    appeals: t("Appeals", "अपीलें"),
    care: t("Customer care", "ग्राहक सेवा"),
    "held-messages": t("Messages kept back", "रोके गए संदेश"),
    listings: t("Listings to approve", "मंज़ूरी के प्रस्ताव"),
    texts: t("New descriptions", "नए विवरण"),
    offers: t("Offers", "प्रस्ताव"),
    matches: t("Same property?", "एक ही संपत्ति?"),
    verifications: t("Identity and registration", "पहचान और पंजीकरण"),
    "identity-samples": t("Look again at passes", "पास की दोबारा जाँच"),
    registrations: t("Look again at RERA numbers", "रेरा नंबर की दोबारा जाँच"),
    authority: t("Right to offer", "बेचने का अधिकार"),
    papers: t("Checklist papers", "सूची के कागज़"),
    signals: t("Unusual behaviour", "असामान्य व्यवहार"),
    "live-video": t("Live video", "लाइव वीडियो"),
    "site-visits": t("Site visits", "मौके की विज़िट"),
    corrections: t("Corrections", "सुधार"),
    approvals: t("Second approval", "दूसरी मंज़ूरी"),
    "data-requests": t("Data requests", "डेटा अनुरोध"),
    feedback: t("Feedback", "राय"),
    "fee-calls": t("Paid days that end", "खत्म होते भुगतान वाले दिन"),
    campaigns: t("Campaigns", "विज्ञापन अभियान"),
    businesses: t("Businesses that advertise", "विज्ञापन देने वाले व्यवसाय"),
    "place-reviews": t("Reviews of places", "जगहों की समीक्षाएँ"),
    "land-records": t("Land record differs", "भूमि रिकॉर्ड में अंतर"),
  };
  const waiting = new Map(queues.data.items.map((item) => [item.name, item.waiting]));
  const tools: Record<string, [string, ReactNode]> = {
    ...(reviewer && {
      pictures: [t("Pictures waiting", "बाकी तस्वीरें"), <Pictures key="pictures" lang={lang} />],
      disputed: [t("Visit answers differ", "विज़िट पर अलग जवाब"), <DisputedVisits key="disputed" lang={lang} />],
      "land-record": [t("Land record", "भूमि रिकॉर्ड"), <LandRecordForm key="land-record" lang={lang} />],
      orders: [t("Legal orders", "कानूनी आदेश"), <Orders key="orders" lang={lang} />],
      joined: [t("Joined properties", "जोड़ी गई संपत्तियाँ"), <Merges key="joined" lang={lang} />],
    }),
    people: [
      t("People", "लोग"),
      <People key="people" lang={lang} admin={admin} reviewer={reviewer} myId={me.data.id} />,
    ],
    ...(admin && {
      professionals: [t("Lawyers and surveyors", "वकील और सर्वेयर"), <Professionals key="professionals" lang={lang} />],
      top: [t("Top of the results", "नतीजों में सबसे ऊपर"), <TopPlaces key="top" lang={lang} id={id} />],
      "listing-fees": [t("Fee for listings", "लिस्टिंग की फ़ीस"), <ListingFees key="listing-fees" lang={lang} />],
      rules: [t("State rules", "राज्य के नियम"), <StateRules key="rules" lang={lang} myId={me.data.id} />],
      places: [t("Places", "जगहें"), <PlaceImports key="places" lang={lang} myId={me.data.id} />],
      "signal-review": [t("Signals looked at", "संकेतों की समीक्षा"), <SignalReview key="signal-review" lang={lang} />],
      incidents: [t("Incidents", "घटनाएँ"), <Incidents key="incidents" lang={lang} />],
      "security-log": [t("Security log", "सुरक्षा लेखा"), <SecurityLog key="security-log" lang={lang} />],
      money: [t("Money", "पैसा"), <Money key="money" lang={lang} />],
      numbers: [t("Numbers", "आँकड़े"), <Numbers key="numbers" lang={lang} />],
      audit: [t("Audit", "लेखा"), <Audit key="audit" lang={lang} />],
      switches: [t("Switches", "स्विच"), <Switches key="switches" lang={lang} />],
    }),
  };
  const open: [string, string][] = [
    ...Object.entries(names).filter(
      ([key]) =>
        waiting.has(key) &&
        (!["campaigns", "fee-calls", "businesses", "identity-samples", "registrations", "land-records"].includes(key) ||
          waiting.get(key)),
    ),
    ...Object.entries(tools).map(([key, [label]]): [string, string] => [key, label]),
  ];
  const onProperty = name === "property" && id !== "";
  const groups = groupsOf(
    lang,
    open.map(([key, label]) => ({ key, label, waiting: waiting.get(key) ?? 0 })),
  );

  return (
    <div className={`${account.account} ${styles.staff}`}>
      <PanelMenu lang={lang} groups={groups} current={name} />
      <div className={account.body}>
        <h1>
          {onProperty
            ? t("Property", "संपत्ति")
            : (Object.fromEntries([...Object.entries(names), ...open])[name] ?? t("Control panel", "कंट्रोल पैनल"))}
        </h1>
        <div className={`${ui.section} ${styles.work}`}>
          {name === "" && <Overview lang={lang} groups={groups} />}
          {onProperty && <Workspace lang={lang} id={id} myId={me.data.id} reviewer={reviewer} admin={admin} />}
          {tools[name]?.[1]}
          {name === "complaints" && id ? (
            <Complaint lang={lang} number={id} reviewer={reviewer} />
          ) : (
            waiting.has(name) && (
              <Queue key={name} lang={lang} name={name} myId={me.data.id} admin={admin} changed={queues.reload} />
            )
          )}
        </div>
      </div>
    </div>
  );
}

/** Queues whose deadline is not simply the day the case came in. Reports show their own. */
const DEADLINES = ["data-requests", "live-video", "site-visits", "campaigns"];

/** Lists of listings, which can be read by price and city. */
const OF_LISTINGS = ["offers", "listings", "texts", "authority", "live-video", "site-visits"];

function Sorting({
  lang,
  sort,
  city,
  choose,
}: {
  lang: Language;
  sort: string;
  city: string;
  choose: (sort: string, city: string) => void;
}) {
  const t = pick(lang);
  const { data } = useLoad<{ items: { id: string; nameEn: string; nameHi: string | null }[] }>("/cities");
  return (
    <div className={ui.row}>
      <label className={ui.field}>
        {t("Order", "क्रम")}
        <select className={ui.input} value={sort} onChange={(event) => choose(event.target.value, city)}>
          <option value="oldest">{t("Oldest first", "पुराने पहले")}</option>
          <option value="price">{t("Highest price first", "सबसे ज़्यादा कीमत पहले")}</option>
        </select>
      </label>
      <label className={ui.field}>
        {t("City", "शहर")}
        <select className={ui.input} value={city} onChange={(event) => choose(sort, event.target.value)}>
          <option value="">{t("All", "सभी")}</option>
          {data?.items.map((one) => (
            <option key={one.id} value={one.id}>
              {(lang === "hi" && one.nameHi) || one.nameEn}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function Queue({
  lang,
  name,
  myId,
  admin,
  changed,
}: {
  lang: Language;
  name: string;
  myId: string;
  admin: boolean;
  changed: () => void;
}) {
  const t = pick(lang);
  const [after, setAfter] = useState<string | null>(null);
  const [sort, setSort] = useState("oldest");
  const [city, setCity] = useState("");
  const asked = new URLSearchParams({
    ...(after && { after }),
    ...(sort !== "oldest" && { sort }),
    ...(city && { city }),
  }).toString();
  const { data, error, reload } = useLoad<Page<Row>>(`/staff/queues/${name}${asked && `?${asked}`}`);
  const [news, setNews] = useState("");
  const around = useMemo(
    () => ({
      say: setNews,
      refused: (code: string) => {
        if (code === "PAPER_CHANGED") {
          setNews(
            pick(lang)(
              "A paper was replaced while you had it open. The new one is shown now.",
              "आपके देखते समय एक कागज़ बदला गया। अब नया कागज़ दिखाया गया है।",
            ),
          );
        }
        if (code === "PAPER_CHANGED" || code === "CLAIMED") reload();
      },
    }),
    [lang, reload],
  );
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const done = () => {
    reload();
    changed();
  };
  return (
    <Around.Provider value={around}>
      <p role="status" className={news ? ui.note : undefined}>
        {news}
      </p>
      <Problem error={error} lang={lang} retry={reload} />
      {OF_LISTINGS.includes(name) && (data.items.length > 1 || sort !== "oldest" || city) && (
        <Sorting
          lang={lang}
          sort={sort}
          city={city}
          choose={(order, place) => {
            setAfter(null);
            setSort(order);
            setCity(place);
          }}
        />
      )}
      {data.items.length === 0 && (
        <Nothing>
          <p>{t("Nothing is waiting here.", "यहाँ कुछ बाकी नहीं है।")}</p>
        </Nothing>
      )}
      <ul className={ui.items}>
        {data.items.map((row) => {
          const held = Boolean(row.claimedBy) && row.claimedBy !== myId;
          return (
            <li key={`${row.caseId}${row.kind ?? ""}`}>
              {/* A case that a colleague holds can be read but not decided. */}
              <fieldset disabled={held} className={ui.stack} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                <QueueRow lang={lang} name={name} row={row} myId={myId} admin={admin} done={done} />
              </fieldset>
              <Links lang={lang} row={row} />
              <p className={ui.help}>
                {t("Waiting since", "कब से बाकी")} {dayTime(row.since, lang)}
              </p>
              {DEADLINES.includes(name) && row.due && new Date(row.due).getFullYear() < 9000 && (
                <p>
                  <Badge tone={new Date(row.due).getTime() < Date.now() + 86_400_000 ? "bad" : "wait"}>
                    {t("Deadline", "अंतिम समय")} {dayTime(row.due, lang)}
                  </Badge>
                </p>
              )}
              <Claim lang={lang} queue={name} row={row} myId={myId} admin={admin} done={reload} />
            </li>
          );
        })}
      </ul>
      <div className={ui.row}>
        {after && (
          <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setAfter(null)}>
            {t("First page", "पहला पेज")}
          </button>
        )}
        {data.next && (
          <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setAfter(data.next)}>
            {t("Next page", "अगला पेज")}
          </button>
        )}
      </div>
    </Around.Provider>
  );
}

function Links({ lang, row }: { lang: Language; row: Row }) {
  const t = pick(lang);
  const path = propertyPath(lang, row);
  if (!path) return null;
  return (
    <p className={ui.row}>
      <a href={path}>{t("Open the property", "संपत्ति खोलें")}</a>
      {row.candidateId && (
        <a href={`/${lang}/staff/property/${row.candidateId}`}>{t("Open the other property", "दूसरी संपत्ति खोलें")}</a>
      )}
    </p>
  );
}

function Claim({
  lang,
  queue,
  row,
  myId,
  admin,
  done,
}: {
  lang: Language;
  queue: string;
  row: Row;
  myId: string;
  admin: boolean;
  done: () => void;
}) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  const mine = row.claimedBy === myId;
  const held = Boolean(row.claimedBy) && !mine;
  const send = async (method: "POST" | "DELETE", body?: object) => {
    const sent = await run(async () => {
      await api(`/staff/queues/${queue}/${row.caseId}/claim`, { method, body });
      return true;
    });
    if (sent) done();
  };
  const button = (label: string, click: () => void) => (
    <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={click}>
      {label}
    </button>
  );
  return (
    <div className={ui.row}>
      {held && (
        <p>
          {t(
            `${row.claimedByName} is working on this until ${dayTime(row.claimedUntil, lang)}.`,
            `${row.claimedByName} ${dayTime(row.claimedUntil, lang)} तक इस पर काम कर रहे हैं।`,
          )}
        </p>
      )}
      {mine && (
        <p>
          {t(
            `You have this case until ${dayTime(row.claimedUntil, lang)}.`,
            `${dayTime(row.claimedUntil, lang)} तक यह मामला आपके पास है।`,
          )}
        </p>
      )}
      {!row.claimedBy && button(t("Take this case", "यह मामला लें"), () => send("POST", {}))}
      {mine && button(t("Give it back", "वापस छोड़ें"), () => send("DELETE"))}
      {held && admin && button(t("Take it over", "अपने पास लें"), () => send("POST", { takeOver: true }))}
      <Problem error={error} lang={lang} />
    </div>
  );
}

function QueueRow({
  lang,
  name,
  row,
  myId,
  admin,
  done,
}: {
  lang: Language;
  name: string;
  row: Row;
  myId: string;
  admin: boolean;
  done: () => void;
}) {
  const t = pick(lang);
  if (name === "feedback") return <FeedbackRow lang={lang} row={row} done={done} />;
  if (name === "fee-calls") return <FeeCallRow lang={lang} row={row} done={done} />;
  if (name === "businesses") return <BusinessRow lang={lang} row={row} done={done} />;
  if (name === "held-messages") return <HeldRow lang={lang} row={row} done={done} />;
  if (name === "care") return <CareRow lang={lang} row={row} myId={myId} done={done} />;
  if (name === "listings") return <ListingRow lang={lang} row={row} done={done} />;
  if (name === "texts") return <TextRow lang={lang} row={row} done={done} />;
  if (name === "offers") return <OfferRow lang={lang} row={row} done={done} />;
  if (name === "matches") return <MatchRow lang={lang} row={row} done={done} />;
  if (name === "verifications") return <IdentityRow lang={lang} row={row} myId={myId} done={done} />;
  if (name === "identity-samples") return <SampleRow lang={lang} row={row} done={done} />;
  if (name === "registrations") return <RegistrationRow lang={lang} row={row} done={done} />;
  if (name === "authority") return <AuthorityRow lang={lang} row={row} done={done} />;
  if (name === "papers") return <PaperRow lang={lang} row={row} done={done} />;
  if (name === "signals") return <SignalRow lang={lang} row={row} done={done} />;
  if (name === "corrections") return <CorrectionRow lang={lang} row={row} done={done} />;
  if (name === "live-video") return <LiveVideoRow lang={lang} row={row} myId={myId} done={done} />;
  if (name === "site-visits") return <VisitRow lang={lang} row={row} myId={myId} done={done} />;
  if (name === "complaints") return <ComplaintRow lang={lang} row={row} />;
  if (name === "appeals") return <AppealRow lang={lang} row={row} done={done} myId={myId} />;
  if (name === "campaigns") {
    return (
      <>
        <h2>{row.typedAddress ?? row.headline}</h2>
        {row.picture && (
          <img src={row.picture} srcSet={advertPicture(row.picture).srcSet} sizes="320px" width={320} alt="" />
        )}
        {row.video && (
          // biome-ignore lint/a11y/useMediaCaption: a business sends no captions
          <Player lang={lang} src={row.video.url} poster={row.video.poster} preload="none" width={320} />
        )}
        {row.videoState === "checking" && (
          <p>
            {t(
              "Its video is still being prepared. Look again soon.",
              "इसका वीडियो अभी तैयार हो रहा है। थोड़ी देर में फिर देखें।",
            )}
          </p>
        )}
        <Facts
          rows={[
            [t("Business", "व्यवसाय"), row.business && [row.business, statusName(lang, row.businessState)]],
            [t("Advert text", "विज्ञापन का विवरण"), row.body],
            [
              t("A click opens", "क्लिक करने पर खुलेगा"),
              row.opens &&
                {
                  website: t("the website", "वेबसाइट"),
                  map: t("the map", "नक्शा"),
                  phone: t("a call", "कॉल"),
                  whatsapp: "WhatsApp",
                  page: t("the page of the business", "व्यवसाय का पेज"),
                }[row.opens as string],
            ],
            [
              t("Where", "कहाँ"),
              row.area?.circles?.map(
                (one: { name: string; km: number }) => `${one.name}, ${one.km} ${t("km", "किमी")}`,
              ),
            ],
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
  if (name === "place-reviews") return <PlaceReviewRow lang={lang} row={row} done={done} />;
  if (name === "land-records") return <LandDifferenceRow lang={lang} row={row} done={done} />;
  if (name === "approvals") return <ApprovalRow lang={lang} row={row} done={done} myId={myId} admin={admin} />;
  return <DataRequestRow lang={lang} row={row} done={done} />;
}
