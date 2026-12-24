"use client";

import dynamic from "next/dynamic";
import { Fragment, type ReactNode, useState } from "react";
import { Badge, Field, Problem, Waiting } from "@/components/forms";
import type { Spot } from "@/components/map";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api, upload } from "@/lib/api";
import { area, dayTime, money } from "@/lib/format";
import type { Language } from "@/lib/site";
import { categoryName, checkName, pick, reasonText, roleName, statusName, typeName } from "@/lib/text";
import type { Me } from "@/lib/types";
import { Audit, StateRules, Switches } from "./admin";
import { Decide } from "./decide";
import { Incidents, Orders, SecurityLog } from "./duties";
import { LandRecordForm, Merges, People, Plans, Professionals } from "./more";

const PlaceMap = dynamic(() => import("@/components/map").then((module) => module.PlaceMap), { ssr: false });

// biome-ignore lint/suspicious/noExplicitAny: every queue has its own columns, read only in its own row
type Row = any;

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

const Facts = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl className={ui.facts}>
    {rows
      .filter(([, value]) => value !== null && value !== undefined && value !== "")
      .map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{value}</dd>
        </div>
      ))}
  </dl>
);

/** Opens one paper for one stated reason. The server writes both down. */
function Paper({ lang, id }: { lang: Language; id: string | null }) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  const [url, setUrl] = useState<string | null>(null);
  if (!id) return null;
  return (
    <div className={ui.row}>
      {url ? (
        <a href={url} target="_blank" rel="noreferrer">
          {t("Open the paper (5 minutes)", "कागज़ खोलें (5 मिनट)")}
        </a>
      ) : (
        <button
          type="button"
          className={`${ui.button} ${ui.quiet}`}
          disabled={busy}
          onClick={() =>
            run(async () => {
              await api("/staff/access", {
                method: "POST",
                body: { subjectType: "document", subjectId: id, reason: "Review of this waiting check" },
              });
              setUrl((await api<{ url: string }>(`/documents/${id}/link`)).url);
            })
          }
        >
          {t("Ask to see the paper", "कागज़ देखने की अनुमति लें")}
        </button>
      )}
      {error?.code === "NOT_FOUND" ? (
        <p role="status">
          {t(
            "The paper is still being prepared. Try again in a moment.",
            "कागज़ अभी तैयार हो रहा है। थोड़ी देर में फिर कोशिश करें।",
          )}
        </p>
      ) : (
        <Problem error={error} lang={lang} />
      )}
    </div>
  );
}

/** Taken on the spot by staff, before the visit is finished. */
function VisitPhotos({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const [sent, setSent] = useState(0);
  const { busy, error, run } = useAction();
  return (
    <>
      <Field label={t("Photos you took there", "वहाँ आपकी ली हुई फ़ोटो")}>
        {(field) => (
          <input
            {...field}
            className={ui.input}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            multiple
            disabled={busy}
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = "";
              run(async () => {
                for (const file of files) {
                  const made = await api<{ id: string }>(`/staff/site-visits/${id}/photos`, {
                    method: "POST",
                    body: { bytes: file.size },
                  });
                  await upload("media", made.id, file, () => {});
                  setSent((count) => count + 1);
                }
              });
            }}
          />
        )}
      </Field>
      <p role="status">{sent > 0 && t(`${sent} photos sent`, `${sent} फ़ोटो भेजी गईं`)}</p>
      <Problem error={error} lang={lang} />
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
  const passFail = [
    { label: t("Pass", "सही है"), body: { result: "passed" } },
    { label: t("Do not pass", "सही नहीं"), body: { result: "failed" }, danger: true },
  ];
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [map, setMap] = useState(false);
  const input = (key: string, label: string, type = "text") => (
    <label className={ui.stack}>
      <span>{label}</span>
      <input
        className={ui.input}
        type={type}
        step="any"
        value={extra[key] ?? ""}
        onChange={(event) => setExtra({ ...extra, [key]: event.target.value })}
      />
    </label>
  );

  if (name === "offers") {
    return (
      <>
        <h2>
          {checkName(lang, row.kind)}: {reasonText(lang, row.reason ?? "")}
        </h2>
        <Facts
          rows={[
            [t("Property", "संपत्ति"), `${typeName(lang, row.type)}, ${area(row.areaSqft, lang)}`],
            [t("Address", "पता"), row.typedAddress],
            [t("Seller", "विक्रेता"), row.seller],
            [t("Description", "विवरण"), row.description],
            [t("Tribal ownership", "आदिवासी मालिकाना"), row.tribalLand],
            [t("Khasra", "खसरा"), row.details?.identity?.khasra],
            [t("RERA number", "रेरा नंबर"), row.details?.identity?.reraNumber ?? row.details?.noReraReason],
          ]}
        />
        {map ? (
          <PlaceMap
            lang={lang}
            label={row.typedAddress}
            center={[row.longitude, row.latitude]}
            zoom={16}
            points={[{ id: null, at: [row.longitude, row.latitude], label: t("Pin", "निशान") }]}
          />
        ) : (
          <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setMap(true)}>
            {t("Show the map", "नक्शा दिखाएँ")}
          </button>
        )}
        <Decide
          lang={lang}
          path={`/staff/offers/${row.offerId}/decision`}
          done={done}
          choices={[
            ...passFail.map((choice) => ({ ...choice, body: { ...choice.body, check: row.kind } })),
            { label: t("Remove the offer", "प्रस्ताव हटाएँ"), body: { action: "remove" }, danger: true },
          ]}
        />
      </>
    );
  }
  if (name === "matches") {
    const sides = [row.property, row.candidate];
    return (
      <>
        <h2>
          {t("Likeness", "समानता")} {Math.round(row.score * 100)}%, {row.signals.metres} m
          {row.signals.overlaps && t(", the land overlaps", ", ज़मीन एक-दूसरे पर चढ़ी है")}
        </h2>
        <div className={ui.two}>
          {sides.map((side, index) => (
            <div key={side.id} className={ui.stack}>
              <h3>{index ? t("Already here", "पहले से") : t("New", "नई")}</h3>
              <Facts
                rows={[
                  [t("Type", "प्रकार"), typeName(lang, side.type)],
                  [t("Address", "पता"), side.typedAddress],
                  [t("Area", "क्षेत्रफल"), area(side.areaSqft, lang)],
                  [t("Numbers", "नंबर"), side.keys.map((key: string) => key.split("|").slice(2).join(" ")).join("; ")],
                ]}
              />
              <div className={ui.row}>
                {side.photos.filter(Boolean).map((photo: { url: string }) => (
                  <img key={photo.url} src={photo.url} alt="" width={110} loading="lazy" />
                ))}
              </div>
            </div>
          ))}
        </div>
        {map ? (
          <PlaceMap
            lang={lang}
            label={t("Both places", "दोनों जगहें")}
            center={[row.property.longitude, row.property.latitude]}
            zoom={18}
            points={sides.map((side, index) => ({
              id: null,
              at: [side.longitude, side.latitude] as Spot,
              label: index ? t("Already here", "पहले से") : t("New", "नई"),
            }))}
            shape={row.property.boundaryGeojson?.coordinates[0]?.slice(0, -1)}
          />
        ) : (
          <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setMap(true)}>
            {t("Show both on the map", "दोनों को नक्शे पर दिखाएँ")}
          </button>
        )}
        <Decide
          lang={lang}
          path={`/staff/matches/${row.id}/decision`}
          done={done}
          choices={[
            { label: t("Same: ask a second person", "एक ही: दूसरे व्यक्ति से पूछें"), body: { same: true } },
            { label: t("Two different places", "दो अलग जगहें"), body: { same: false } },
          ]}
        />
      </>
    );
  }
  if (name === "verifications") {
    return (
      <>
        <h2>{checkName(lang, row.kind)}</h2>
        <Facts
          rows={[
            [t("Name on the account", "खाते का नाम"), row.name],
            [t("Number given", "दिया गया नंबर"), row.reference],
          ]}
        />
        <Paper lang={lang} id={row.documentId} />
        {row.kind !== "identity" && input("expiresOn", t("Ends on", "अंतिम तारीख"), "date")}
        <Decide
          lang={lang}
          path={`/staff/verifications/${row.id}/decision`}
          done={done}
          choices={passFail.map((choice) => ({
            ...choice,
            body: { ...choice.body, ...(extra.expiresOn && { expiresOn: extra.expiresOn }) },
          }))}
        />
      </>
    );
  }
  if (name === "authority") {
    return (
      <>
        <h2>{checkName(lang, row.kind)}</h2>
        <Facts
          rows={[
            [t("Seller", "विक्रेता"), `${row.seller}, ${roleName(lang, row.sellerRole)}`],
            [t("Address", "पता"), row.typedAddress],
            [t("Khasra", "खसरा"), row.details?.identity?.khasra],
            [t("Note", "टिप्पणी"), row.note && reasonText(lang, row.note)],
          ]}
        />
        <Paper lang={lang} id={row.documentId} />
        <Decide lang={lang} path={`/staff/authority/${row.id}/decision`} done={done} choices={passFail} />
      </>
    );
  }
  if (name === "papers") {
    return (
      <>
        <h2>{row.kind.replaceAll("_", " ")}</h2>
        <Facts
          rows={[
            [t("Seller", "विक्रेता"), row.seller],
            [t("Address", "पता"), row.typedAddress],
            [t("Khasra", "खसरा"), row.details?.identity?.khasra],
          ]}
        />
        <Paper lang={lang} id={row.documentId} />
        <Decide lang={lang} path={`/staff/papers/${row.id}/decision`} done={done} choices={passFail} />
      </>
    );
  }
  if (name === "signals") {
    const what: Record<string, string> = {
      odd_price: t("Price far from the usual one", "कीमत सामान्य से बहुत अलग"),
      same_message: t("The same message to many people", "एक ही संदेश कई लोगों को"),
      same_number: t("One registration number on two accounts", "दो खातों पर एक ही पंजीकरण नंबर"),
      same_paper: t("One paper on two accounts", "दो खातों पर एक ही कागज़"),
    };
    return (
      <>
        <h2>{what[row.kind] ?? row.kind}</h2>
        <Facts
          rows={[
            [t("Person", "व्यक्ति"), `${row.name}, ${row.accountId}`],
            [t("Price", "कीमत"), row.details.pricePaise && money(row.details.pricePaise, lang)],
            [t("Usual price", "सामान्य कीमत"), row.details.usualPaise && money(row.details.usualPaise, lang)],
            [t("Chats in a day", "एक दिन में बातचीत"), row.details.chats],
            [t("Other accounts", "दूसरे खाते"), row.details.others?.join(", ")],
          ]}
        />
        <p className={ui.help}>
          {t(
            "An honest person can look like this too. To act, use People or the offer’s own page.",
            "ईमानदार व्यक्ति भी ऐसा दिख सकता है। कार्रवाई के लिए लोग या प्रस्ताव का पेज इस्तेमाल करें।",
          )}
        </p>
        <Decide
          lang={lang}
          path={`/staff/signals/${row.id}/decision`}
          done={done}
          reasonLabel={t("What you found", "आपने क्या पाया")}
          choices={[{ label: t("Looked at", "देख लिया"), body: {} }]}
        />
      </>
    );
  }
  if (name === "corrections") {
    return (
      <>
        <h2>{row.typedAddress}</h2>
        <Facts
          rows={[
            [t("Reason", "कारण"), row.reason],
            ...Object.entries(row.proposed).map(([key, value]): [string, ReactNode] => [
              key,
              <Fragment key={key}>
                {String(row[key] ?? "")} → {typeof value === "object" ? JSON.stringify(value) : String(value)}
              </Fragment>,
            ]),
          ]}
        />
        <Decide lang={lang} path={`/staff/corrections/${row.id}/decision`} done={done} choices={passFail} />
      </>
    );
  }
  if (name === "live-video") {
    const points: [string, string][] = [
      [
        "sellerFaceMatchesIdentity",
        t("The seller’s face matches the identity card", "विक्रेता का चेहरा पहचान पत्र से मिलता है"),
      ],
      ["placeMatchesPin", t("The place matches the pin", "जगह निशान से मेल खाती है")],
      ["boundaryShown", t("The whole boundary was shown", "पूरी सीमा दिखाई गई")],
      ["nobodyElseInPossession", t("Nobody else uses the land", "ज़मीन कोई और इस्तेमाल नहीं कर रहा")],
    ];
    const checklist = Object.fromEntries(points.map(([key]) => [key, extra[key] === "yes"]));
    return (
      <>
        <h2>
          {row.seller}, {row.scheduledAt && dayTime(row.scheduledAt, lang)}
        </h2>
        <p>{row.typedAddress}</p>
        {points.map(([key, label]) => (
          <label key={key} className={ui.tick}>
            <input
              type="checkbox"
              checked={extra[key] === "yes"}
              onChange={(event) => setExtra({ ...extra, [key]: event.target.checked ? "yes" : "" })}
            />
            <span>{label}</span>
          </label>
        ))}
        <Decide
          lang={lang}
          path={`/staff/live-video/${row.id}/complete`}
          done={done}
          choices={passFail.map((choice) => ({ ...choice, body: { ...choice.body, checklist } }))}
        />
      </>
    );
  }
  if (name === "site-visits") {
    return (
      <>
        <h2>{row.typedAddress}</h2>
        <p>
          {row.scheduledAt && dayTime(row.scheduledAt, lang)} ({row.latitude.toFixed(5)}, {row.longitude.toFixed(5)})
        </p>
        <button
          type="button"
          className={`${ui.button} ${ui.quiet}`}
          onClick={() =>
            navigator.geolocation?.getCurrentPosition(({ coords }) =>
              setExtra({ ...extra, latitude: String(coords.latitude), longitude: String(coords.longitude) }),
            )
          }
        >
          {t("I am here: use my position", "मैं यहीं हूँ: मेरी जगह लें")}
        </button>
        <div className={ui.two}>
          {input("latitude", t("Latitude", "अक्षांश"), "number")}
          {input("longitude", t("Longitude", "देशांतर"), "number")}
        </div>
        <VisitPhotos lang={lang} id={row.id} />
        <Decide
          lang={lang}
          path={`/staff/site-visits/${row.id}/complete`}
          done={done}
          reasonKey="findings"
          reasonLabel={t("What you saw", "आपने क्या देखा")}
          choices={[
            {
              label: t("Finish the visit", "विज़िट पूरी करें"),
              body: { latitude: Number(extra.latitude), longitude: Number(extra.longitude) },
            },
          ]}
        />
      </>
    );
  }
  if (name === "complaints") {
    const due = new Date(row.acknowledgedAt ? row.resolveBy : row.acknowledgeBy);
    return (
      <>
        <div className={`${ui.row} ${ui.between}`}>
          <h2>
            <a href={`/${lang}/staff/complaints/${row.number}`}>
              {row.number}, {categoryName(lang, row.category)}
            </a>
          </h2>
          <Badge tone={due.getTime() < Date.now() + 86_400_000 ? "bad" : "wait"}>
            {row.acknowledgedAt ? t("Decide by", "फ़ैसला करें") : t("Answer by", "जवाब दें")} {dayTime(due, lang)}
          </Badge>
        </div>
        <p>{row.description}</p>
      </>
    );
  }
  if (name === "appeals") {
    return (
      <>
        <h2>
          {row.number}, {categoryName(lang, row.category)}
        </h2>
        <Facts
          rows={[
            [t("First decision", "पहला फ़ैसला"), statusName(lang, row.outcome ?? "")],
            [t("Appeal", "अपील"), row.reason],
          ]}
        />
        {row.firstReviewer === myId ? (
          <p>
            {t(
              "You made the first decision, so somebody else must decide.",
              "पहला फ़ैसला आपका था, इसलिए कोई और तय करेगा।",
            )}
          </p>
        ) : (
          <Decide
            lang={lang}
            path={`/staff/complaints/${row.number}/appeal-decision`}
            done={done}
            choices={[
              { label: t("Keep the decision", "फ़ैसला कायम रखें"), body: { outcome: "kept" } },
              { label: t("Change it", "फ़ैसला बदलें"), body: { outcome: "changed" } },
            ]}
          />
        )}
      </>
    );
  }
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
  if (name === "approvals") {
    return (
      <>
        <h2>{row.action}</h2>
        <Facts
          rows={[
            [t("Asked by", "किसने माँगा"), row.requester],
            [t("Reason", "कारण"), row.reason],
            [t("About", "किस बारे में"), `${row.subjectType} ${row.subjectId}`],
          ]}
        />
        {row.requestedBy === myId ? (
          <p>{t("You asked for this, so somebody else must approve.", "यह आपने माँगा है, इसलिए कोई और मंज़ूरी देगा।")}</p>
        ) : (
          <Decide
            lang={lang}
            path={`/staff/approvals/${row.id}`}
            done={done}
            reasonKey={null}
            choices={[
              { label: t("Approve", "मंज़ूर करें"), body: { decision: "approved" } },
              { label: t("Refuse", "मना करें"), body: { decision: "refused" }, danger: true },
            ]}
          />
        )}
      </>
    );
  }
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

/** Private chats open only for a named report, for one hour. */
function ReportedChat({ lang, id, number }: { lang: Language; id: string; number: number }) {
  const t = pick(lang);
  const [messages, setMessages] = useState<Row[] | null>(null);
  if (messages) {
    return (
      <ol className={ui.items}>
        {messages.map((message) => (
          <li key={message.sequence}>
            <p>{message.body}</p>
            <p className={ui.help}>
              {t("Person", "व्यक्ति")} {message.senderId.slice(-4)}, {dayTime(message.sentAt, lang)}
            </p>
          </li>
        ))}
      </ol>
    );
  }
  return (
    <>
      <h3>{t("Read the chat", "बातचीत पढ़ें")}</h3>
      <Decide
        lang={lang}
        path="/staff/access"
        reasonLabel={t("Why you need to read it (recorded)", "पढ़ने की ज़रूरत क्यों है (दर्ज होगा)")}
        done={async () => setMessages((await api<{ items: Row[] }>(`/staff/conversations/${id}/messages`)).items)}
        choices={[
          {
            label: t("Open for one hour", "एक घंटे के लिए खोलें"),
            body: { subjectType: "conversation", subjectId: id, complaint: number },
          },
        ]}
      />
    </>
  );
}

function Complaint({ lang, number }: { lang: Language; number: string }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<Row>(`/staff/complaints/${encodeURIComponent(number)}`);
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const publicPath: Record<string, string> = { property: "property", account: "seller" };
  return (
    <>
      <h2>
        {data.number}, {categoryName(lang, data.category)}
      </h2>
      <Facts
        rows={[
          [t("Received", "मिली"), dayTime(data.createdAt, lang)],
          [t("Answer by", "जवाब दें"), dayTime(data.acknowledgeBy, lang)],
          [t("Decide by", "फ़ैसला करें"), dayTime(data.resolveBy, lang)],
          [t("Other reports about this", "इस बारे में दूसरी शिकायतें"), data.otherReports],
          [
            t("About", "किस बारे में"),
            publicPath[data.subjectType] ? (
              <a key="about" href={`/${lang}/${publicPath[data.subjectType]}/${data.subjectId}`}>
                {data.subjectType}
              </a>
            ) : (
              `${data.subjectType} ${data.subjectId ?? ""}`
            ),
          ],
        ]}
      />
      <p>{data.description}</p>
      <ul className={ui.items}>
        {data.replies.map((reply: Row) => (
          <li key={reply.id}>
            <p>{reply.body}</p>
            <p className={ui.help}>{dayTime(reply.createdAt, lang)}</p>
          </li>
        ))}
      </ul>
      {data.conversationId && <ReportedChat lang={lang} id={data.conversationId} number={data.number} />}
      {data.resolvedAt ? (
        <Badge>{statusName(lang, data.outcome)}</Badge>
      ) : (
        <>
          <h3>{t("Answer", "जवाब")}</h3>
          <Decide
            lang={lang}
            path={`/staff/complaints/${data.number}/reply`}
            done={reload}
            reasonKey="body"
            reasonLabel={t("The reporter reads this", "शिकायत करने वाला इसे पढ़ेगा")}
            choices={[{ label: t("Send the answer", "जवाब भेजें"), body: {} }]}
          />
          <h3>{t("Decide", "फ़ैसला")}</h3>
          <Decide
            lang={lang}
            path={`/staff/complaints/${data.number}/decision`}
            done={reload}
            choices={[
              { label: t("The report is right", "शिकायत सही है"), body: { outcome: "upheld" } },
              { label: t("The report is not right", "शिकायत सही नहीं"), body: { outcome: "not_upheld" } },
            ]}
          />
          {data.subjectType === "offer" && data.subjectId && (
            <>
              <h3>{t("Remove the offer", "प्रस्ताव हटाएँ")}</h3>
              <Decide
                lang={lang}
                path={`/staff/offers/${data.subjectId}/decision`}
                done={reload}
                choices={[{ label: t("Remove", "हटाएँ"), body: { action: "remove" }, danger: true }]}
              />
            </>
          )}
        </>
      )}
    </>
  );
}
