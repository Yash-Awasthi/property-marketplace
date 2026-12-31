"use client";

import { type FormEvent, useEffect, useState } from "react";
import { MapGround } from "@/components/bones";
import { FilePick } from "@/components/file-pick";
import { Badge, Field, Problem, toneOf, Waiting } from "@/components/forms";
import type { Spot } from "@/components/map";
import { PlaceInput } from "@/components/place-input";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import dynamic from "@/lib/dynamic";
import { day, money, parseMoney } from "@/lib/format";
import type { Language } from "@/lib/site";
import { BUSINESS_KINDS, businessKind, pick, reasonText, statusName } from "@/lib/text";
import type { Locality } from "@/lib/types";
import type { SectionProps } from "../section";
import { useShown } from "./more";

const PlaceMap = dynamic(() => import("@/components/map").then((module) => module.PlaceMap), {
  ssr: false,
  meanwhile: <MapGround />,
});

interface Business {
  id: string;
  name: string;
  category: string;
  about: string;
  website: string | null;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
  state: "checking" | "approved" | "refused";
  reason: string | null;
}
interface Reply {
  open: boolean;
  business: Business | null;
  prices: { viewPaise: number; clickPaise: number };
  mostAreas: number;
  mostKm: number;
  videoSeconds: number;
  videoBytes: number;
  /** False while no payment company is connected: an advert is then sent instead of paid. */
  payments: boolean;
}
interface Running {
  id: string;
  businessId: string | null;
  headline: string;
  videoState: "checking" | "ready" | "refused" | null;
  videoReason: string | null;
  status: string;
  budgetPaise: number;
  spentPaise: number;
  views: number;
  clicks: number;
  startsAt: string;
  endsAt: string;
}
interface Area {
  name: string;
  latitude: number;
  longitude: number;
  km: number;
}

export function BusinessAdverts({ lang }: SectionProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<Reply>("/me/business");
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  return (
    <>
      <h1>{t("Advertise your business", "अपने व्यवसाय का विज्ञापन दें")}</h1>
      <p className={ui.lead}>
        {t(
          "For painters, movers, interiors and other services for the home. Each advert is marked as one and shows beside listings near the places you choose.",
          "पेंटर, सामान ले जाने वाले, इंटीरियर और घर की दूसरी सेवाओं के लिए। हर विज्ञापन पर निशान रहता है, और वह आपकी चुनी जगहों के पास की लिस्टिंग के साथ दिखता है।",
        )}
      </p>
      <p className={ui.help}>
        {t(
          "Not accepted: anyone who offers property or finds buyers, lawyers, loans, alcohol, tobacco, gambling and medicine.",
          "स्वीकार नहीं: संपत्ति बेचने या खरीदार ढूँढने वाले, वकील, कर्ज़, शराब, तंबाकू, जुआ और दवाएँ।",
        )}
      </p>
      {data.open ? (
        <>
          <BusinessForm key={data.business?.id} lang={lang} business={data.business} saved={reload} />
          {data.business && data.business.state !== "refused" && (
            <Adverts lang={lang} data={data} business={data.business} />
          )}
        </>
      ) : (
        <p className={ui.note}>{t("Adverts are not open yet.", "विज्ञापन अभी शुरू नहीं हुए हैं।")}</p>
      )}
    </>
  );
}

function BusinessForm({ lang, business, saved }: { lang: Language; business: Business | null; saved: () => void }) {
  const t = pick(lang);
  const [form, setForm] = useState({
    name: business?.name ?? "",
    category: business?.category ?? "interiors",
    about: business?.about ?? "",
    website: business?.website ?? "",
    phone: business?.phone?.slice(3) ?? "",
  });
  const [place, setPlace] = useState(
    business?.latitude != null && business.longitude != null
      ? { latitude: business.latitude, longitude: business.longitude }
      : null,
  );
  const [note, setNote] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api("/me/business", {
        method: "PUT",
        body: {
          name: form.name,
          category: form.category,
          about: form.about,
          website: form.website.trim() || null,
          phone: form.phone.trim() ? `+91${form.phone.replace(/\D/g, "").slice(-10)}` : null,
          place,
        },
      });
      saved();
    });
  };
  const here = () =>
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setPlace({ latitude: coords.latitude, longitude: coords.longitude });
        setNote(null);
      },
      () => setNote(t("Your position was not found.", "आपकी जगह नहीं मिली।")),
      { enableHighAccuracy: true, timeout: 20_000 },
    );
  return (
    <section className={ui.section}>
      <div className={`${ui.row} ${ui.between}`}>
        <h2>{t("Your business", "आपका व्यवसाय")}</h2>
        {business && <Badge tone={toneOf(business.state)}>{statusName(lang, business.state)}</Badge>}
      </div>
      {business?.state === "refused" && <p className={`${ui.note} ${ui.alarm}`}>{business.reason}</p>}
      {business?.state === "checking" && (
        <p className={ui.note}>
          {t(
            "An administrator looks at it. You can prepare the first advert meanwhile.",
            "एक प्रशासक इसे देख रहा है। तब तक आप पहला विज्ञापन तैयार कर सकते हैं।",
          )}
        </p>
      )}
      <form className={ui.stack} onSubmit={save}>
        <div className={ui.two}>
          <Field label={t("Name", "नाम")} fault={error?.fields.name}>
            {(field) => (
              <input
                {...field}
                className={ui.input}
                required
                minLength={2}
                maxLength={120}
                autoComplete="organization"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
            )}
          </Field>
          <Field label={t("Kind", "प्रकार")}>
            {(field) => (
              <select
                {...field}
                value={form.category}
                onChange={(event) => setForm({ ...form, category: event.target.value })}
              >
                {Object.keys(BUSINESS_KINDS).map((key) => (
                  <option key={key} value={key}>
                    {businessKind(lang, key)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <Field
          label={t("What you offer", "आप क्या देते हैं")}
          help={t(
            "Without phone numbers and links. They have their own fields.",
            "फ़ोन नंबर और लिंक के बिना। उनके लिए अलग जगह है।",
          )}
          fault={error?.fields.about}
        >
          {(field) => (
            <textarea
              {...field}
              required
              minLength={10}
              maxLength={2000}
              value={form.about}
              onChange={(event) => setForm({ ...form, about: event.target.value })}
            />
          )}
        </Field>
        <div className={ui.two}>
          <Field label={t("Website, if you want", "वेबसाइट, यदि चाहें")} help="https://" fault={error?.fields.website}>
            {(field) => (
              <input
                {...field}
                className={ui.input}
                type="url"
                autoComplete="url"
                pattern="https://.*"
                maxLength={300}
                value={form.website}
                onChange={(event) => setForm({ ...form, website: event.target.value })}
              />
            )}
          </Field>
          <Field
            label={t("Public phone number, if you want", "सार्वजनिक फ़ोन नंबर, यदि चाहें")}
            help={t("Everybody can see it. 10 digits", "इसे सब देख सकते हैं। 10 अंक")}
            fault={error?.fields.phone}
          >
            {(field) => (
              <input
                {...field}
                className={ui.input}
                inputMode="tel"
                autoComplete="tel-national"
                pattern="[1-9][0-9]{9}"
                value={form.phone}
                onChange={(event) => setForm({ ...form, phone: event.target.value })}
              />
            )}
          </Field>
        </div>
        <div className={ui.row}>
          <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={here}>
            {place ? t("Set the place again", "जगह फिर चुनें") : t("My shop is where I am now", "मेरी दुकान यहीं है जहाँ मैं हूँ")}
          </button>
          {place && (
            <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setPlace(null)}>
              {t("Remove the place", "जगह हटाएँ")}
            </button>
          )}
          <span role="status">{note ?? (place && `${place.latitude.toFixed(5)}, ${place.longitude.toFixed(5)}`)}</span>
        </div>
        {business?.state === "approved" && (
          <p className={ui.help}>
            {t(
              "After a change an administrator looks again. Your adverts wait until then.",
              "बदलाव के बाद प्रशासक फिर देखता है। तब तक आपके विज्ञापन रुके रहते हैं।",
            )}
          </p>
        )}
        <Problem error={error} lang={lang} />
        <button type="submit" className={ui.button} disabled={busy}>
          {t("Save the business", "व्यवसाय सहेजें")}
        </button>
      </form>
    </section>
  );
}

function Adverts({ lang, data, business }: { lang: Language; data: Reply; business: Business }) {
  const t = pick(lang);
  const list = useLoad<{ items: Running[] }>("/campaigns");
  const mine = list.data?.items.filter((item) => item.businessId !== null);
  const { shown, more } = useShown(lang, mine);
  const { busy, error, run } = useAction();
  const set = (id: string, status: string) =>
    run(async () => {
      await api(`/campaigns/${id}`, { method: "PATCH", body: { status } });
      list.reload();
    });
  const send = (id: string) =>
    run(async () => {
      await api(`/me/business/adverts/${id}/send`, { method: "POST" });
      list.reload();
    });
  return (
    <>
      <section className={ui.section}>
        <h2>{t("Your adverts", "आपके विज्ञापन")}</h2>
        <Problem error={error} lang={lang} />
        {mine?.length === 0 && <p>{t("You have no adverts.", "आपका कोई विज्ञापन नहीं है।")}</p>}
        <ul className={ui.items}>
          {shown.map((item) => (
            <li key={item.id}>
              <div className={`${ui.row} ${ui.between}`}>
                <strong>{item.headline}</strong>
                <Badge tone={toneOf(item.status)}>{statusName(lang, item.status)}</Badge>
              </div>
              <p>
                {t(`Seen by ${item.views}, opened by ${item.clicks}.`, `${item.views} ने देखा, ${item.clicks} ने खोला।`)}{" "}
                {t(
                  `${money(item.spentPaise, lang, true)} used of ${money(item.budgetPaise, lang, true)}.`,
                  `${money(item.budgetPaise, lang, true)} में से ${money(item.spentPaise, lang, true)} खर्च।`,
                )}
              </p>
              {item.videoState === "checking" && (
                <p className={ui.help}>{t("The video is being prepared.", "वीडियो तैयार हो रहा है।")}</p>
              )}
              {item.videoState === "refused" && (
                <p className={ui.fault}>
                  {t("The video cannot be used:", "वीडियो इस्तेमाल नहीं हो सकता:")}{" "}
                  {reasonText(lang, item.videoReason ?? "")}
                </p>
              )}
              {item.spentPaise > 0 && (
                <p className={ui.help}>
                  <a href={`/${lang}/account/care?topic=advert&subject=${encodeURIComponent(item.headline)}`}>
                    {t("Ask us to check the count of a day", "किसी दिन की गिनती जाँचने को कहें")}
                  </a>
                </p>
              )}
              <p className={ui.help}>
                {day(item.startsAt, lang)} {t("to", "से")} {day(item.endsAt, lang)}
              </p>
              <div className={ui.row}>
                {item.status === "draft" && !data.payments && (
                  <button type="button" className={ui.button} disabled={busy} onClick={() => send(item.id)}>
                    {t("Send it for approval", "मंज़ूरी के लिए भेजें")}
                  </button>
                )}
                {item.status === "draft" && data.payments && (
                  <a className={ui.button} href={`/${lang}/account/payments`}>
                    {t("Pay for it", "इसका भुगतान करें")}
                  </a>
                )}
                {(item.status === "running" || item.status === "paused") && (
                  <button
                    type="button"
                    className={`${ui.button} ${ui.quiet}`}
                    disabled={busy}
                    onClick={() => set(item.id, item.status === "running" ? "paused" : "running")}
                  >
                    {item.status === "running" ? t("Pause", "रोकें") : t("Continue", "फिर चलाएँ")}
                  </button>
                )}
                {!["ended", "refused"].includes(item.status) && (
                  <button
                    type="button"
                    data-hold=""
                    className={`${ui.button} ${ui.danger}`}
                    disabled={busy}
                    onClick={() => set(item.id, "ended")}
                  >
                    {t("End it", "समाप्त करें")}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
        {more}
      </section>
      <NewAdvert lang={lang} data={data} business={business} made={list.reload} />
    </>
  );
}

/** The edge of an area, as the map draws it. */
const edge = ({ latitude, longitude, km }: Area): Spot[] =>
  Array.from({ length: 36 }, (_, at) => {
    const turn = (at / 36) * 2 * Math.PI;
    return [
      longitude + ((km / 111.32) * Math.cos(turn)) / Math.cos((latitude * Math.PI) / 180),
      latitude + (km / 110.57) * Math.sin(turn),
    ];
  });

/** Any point as an area, and what one area covers. Opened by hand, because each map costs. */
function AreaMap({
  lang,
  start,
  areas,
  full,
  add,
}: {
  lang: Language;
  start: Spot;
  areas: Area[];
  full: boolean;
  add: (at: Spot) => void;
}) {
  const t = pick(lang);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<Spot>(start);
  const [shown, setShown] = useState<string>();
  const area = areas.find((one) => one.name === shown) ?? areas.at(-1);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t("Choose a point on the map", "नक्शे पर जगह चुनें")}</summary>
      {open && (
        <div className={ui.stack}>
          <PlaceMap
            lang={lang}
            label={t("Map for a new area", "नए इलाके का नक्शा")}
            center={at}
            zoom={11}
            shape={area && edge(area)}
            onPin={setAt}
          />
          <div className={ui.row}>
            <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={full} onClick={() => add(at)}>
              {t("Add the point in the middle", "बीच की जगह जोड़ें")}
            </button>
            {areas.map((one) => (
              <button
                key={one.name}
                type="button"
                className={`${ui.button} ${ui.quiet}`}
                aria-pressed={one === area}
                onClick={() => {
                  setShown(one.name);
                  setAt([one.longitude, one.latitude]);
                }}
              >
                {t(`Show ${one.name}`, `${one.name} दिखाएँ`)}
              </button>
            ))}
          </div>
        </div>
      )}
    </details>
  );
}

function NewAdvert({
  lang,
  data,
  business,
  made,
}: {
  lang: Language;
  data: Reply;
  business: Business;
  made: () => void;
}) {
  const t = pick(lang);
  const empty = { headline: "", body: "", opens: "page", pays: "both", budget: "", daily: "", from: "", to: "" };
  const [form, setForm] = useState(empty);
  const [areas, setAreas] = useState<Area[]>([]);
  const [picture, setPicture] = useState<File | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const megabytes = Math.round(data.videoBytes / 2 ** 20);
  const [views, setViews] = useState<number | null>(null);
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAction();
  useEffect(() => {
    if (!areas.length) return setViews(null);
    const timer = setTimeout(() => {
      api<{ views: number }>("/me/business/estimate", { method: "POST", body: { areas } })
        .then((reply) => setViews(reply.views))
        .catch(() => setViews(null));
    }, 400);
    return () => clearTimeout(timer);
  }, [areas]);
  const add = (found: Locality | null) => {
    if (!found || found.latitude == null || found.longitude == null || areas.length >= data.mostAreas) return;
    if (areas.some((area) => area.latitude === found.latitude && area.longitude === found.longitude)) return;
    const called = (lang === "hi" && found.nameHi) || found.nameEn;
    // Two cities may have a Civil Lines each.
    let name = called;
    for (let number = 2; areas.some((area) => area.name === name); number++) name = `${called} ${number}`;
    setAreas([
      ...areas,
      {
        name,
        latitude: found.latitude,
        longitude: found.longitude,
        km: Math.min(data.mostKm, Math.max(1, found.kind === "city" ? 10 : 3)),
      },
    ]);
  };
  const addPoint = ([longitude, latitude]: Spot) => {
    let number = 1;
    const name = () => t(`Point ${number}`, `जगह ${number}`);
    while (areas.some((area) => area.name === name())) number++;
    setAreas([...areas, { name: name(), latitude, longitude, km: 3 }]);
  };
  const budget = parseMoney(form.budget);
  const daily = form.daily.trim() ? parseMoney(form.daily) : undefined;
  const opens = [
    ["page", t("The page of the business here", "यहाँ व्यवसाय का पेज"), true],
    ["website", t("The website", "वेबसाइट"), Boolean(business.website)],
    ["phone", t("A call to the public number", "सार्वजनिक नंबर पर कॉल"), Boolean(business.phone)],
    ["whatsapp", t("WhatsApp of the public number", "सार्वजनिक नंबर का WhatsApp"), Boolean(business.phone)],
    ["map", t("The place in Google Maps", "गूगल मैप्स में जगह"), business.latitude !== null],
  ] as const;
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const { id } = await api<{ id: string }>("/me/business/adverts", {
        method: "POST",
        body: {
          headline: form.headline,
          body: form.body,
          opens: form.opens,
          pays: form.pays,
          areas,
          budgetPaise: budget,
          ...(daily !== undefined && { dailyPaise: daily }),
          startsAt: `${form.from}T00:00:00+05:30`,
          endsAt: `${form.to}T23:59:59+05:30`,
        },
      });
      try {
        if (picture) await api(`/me/business/adverts/${id}/picture`, { method: "PUT", body: picture });
        if (video) await api(`/me/business/adverts/${id}/video`, { method: "PUT", body: video });
      } catch (problem) {
        // The form stays filled and is sent again, which would leave this one as a second advert.
        await api(`/campaigns/${id}`, { method: "PATCH", body: { status: "ended" } }).catch(() => {});
        made();
        throw problem;
      }
      setForm(empty);
      setAreas([]);
      setPicture(null);
      setVideo(null);
      setDone(true);
      made();
    });
  };
  const text = (key: "headline" | "body", label: string, most: number) => (
    <Field label={label} help={`${form[key].length}/${most}`} fault={error?.fields[key]}>
      {(field) => (
        <input
          {...field}
          className={ui.input}
          required
          minLength={3}
          maxLength={most}
          value={form[key]}
          onChange={(event) => setForm({ ...form, [key]: event.target.value })}
        />
      )}
    </Field>
  );
  return (
    <section className={ui.section}>
      <h2>{t("New advert", "नया विज्ञापन")}</h2>
      {done && (
        <p className={`${ui.note} ${ui.good}`} role="status">
          {data.payments
            ? t(
                "Saved. It is checked once it is paid, and then it runs.",
                "सहेजा गया। भुगतान के बाद इसकी जाँच होगी, और फिर यह चलेगा।",
              )
            : t(
                "Saved. Look at it above and send it for approval. We agree with you on the payment before it runs.",
                "सहेजा गया। इसे ऊपर देखें और मंज़ूरी के लिए भेजें। चलने से पहले हम आपसे भुगतान तय करेंगे।",
              )}
        </p>
      )}
      <form className={ui.stack} onSubmit={save}>
        {text("headline", t("Headline", "शीर्षक"), 60)}
        {text("body", t("One sentence", "एक वाक्य"), 160)}
        <Field
          label={t("Picture, if you want", "तस्वीर, यदि चाहें")}
          help={t(
            "Wide, 16 to 9, best 1600 by 900 pixels. Keep what matters in the middle: tall places cut the sides.",
            "चौड़ी, 16:9, सबसे अच्छी 1600 x 900 पिक्सेल। ज़रूरी चीज़ बीच में रखें: ऊँची जगहों पर किनारे कट जाते हैं।",
          )}
        >
          {(field) => (
            <FilePick
              lang={lang}
              {...field}
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => setPicture(event.target.files?.[0] ?? null)}
            />
          )}
        </Field>
        <Field
          label={t("Video, if you want", "वीडियो, यदि चाहें")}
          help={t(
            `At most ${data.videoSeconds} seconds and ${megabytes} MB. It takes the place of the picture and plays only when somebody presses it.`,
            `ज़्यादा से ज़्यादा ${data.videoSeconds} सेकंड और ${megabytes} MB। यह तस्वीर की जगह दिखता है और तभी चलता है जब कोई इसे दबाए।`,
          )}
          fault={video && video.size > data.videoBytes ? t("This file is too large", "यह फ़ाइल बहुत बड़ी है") : undefined}
        >
          {(field) => (
            <FilePick
              lang={lang}
              {...field}
              accept="video/mp4,video/quicktime,video/webm"
              onChange={(event) => setVideo(event.target.files?.[0] ?? null)}
            />
          )}
        </Field>
        <Field label={t("A click opens", "क्लिक करने पर खुलेगा")} fault={error?.fields.opens}>
          {(field) => (
            <select {...field} value={form.opens} onChange={(event) => setForm({ ...form, opens: event.target.value })}>
              {opens.map(([key, name, ready]) => (
                <option key={key} value={key} disabled={!ready}>
                  {name}
                  {!ready && t(" (add it above)", " (ऊपर जोड़ें)")}
                </option>
              ))}
            </select>
          )}
        </Field>
        <fieldset className={ui.group}>
          <legend>{t("Where it shows", "कहाँ दिखेगा")}</legend>
          <PlaceInput key={areas.length} lang={lang} value={null} onChange={add} optional={areas.length > 0} />
          <AreaMap
            lang={lang}
            start={
              business.longitude === null || business.latitude === null
                ? [81.63, 21.25]
                : [business.longitude, business.latitude]
            }
            areas={areas}
            full={areas.length >= data.mostAreas}
            add={addPoint}
          />
          <ul className={ui.items}>
            {areas.map((area, at) => (
              <li key={area.name}>
                <label>
                  {area.name}: {t(`${area.km} km around`, `${area.km} किमी तक`)}
                  <input
                    type="range"
                    style={{ display: "block", width: "100%", minHeight: 44 }}
                    min={1}
                    max={data.mostKm}
                    value={area.km}
                    onChange={(event) =>
                      setAreas(
                        areas.map((one, index) => (index === at ? { ...one, km: Number(event.target.value) } : one)),
                      )
                    }
                  />
                </label>
                <button
                  type="button"
                  className={`${ui.button} ${ui.quiet}`}
                  onClick={() => setAreas(areas.filter((_, index) => index !== at))}
                >
                  {t("Remove", "हटाएँ")}
                  <span className={ui.hidden}> {area.name}</span>
                </button>
              </li>
            ))}
          </ul>
          <p role="status">
            {views !== null &&
              t(
                `Listings there were opened ${views} times in the last seven days.`,
                `वहाँ की लिस्टिंग पिछले सात दिनों में ${views} बार खोली गईं।`,
              )}
          </p>
        </fieldset>
        <Field
          label={t("You pay for", "आप किसके पैसे देंगे")}
          help={t(
            `${money(data.prices.viewPaise, lang, true)} for a person who sees it, ${money(data.prices.clickPaise, lang, true)} for one who opens it. Each counts once a day.`,
            `देखने वाले हर व्यक्ति के ${money(data.prices.viewPaise, lang, true)}, खोलने वाले के ${money(data.prices.clickPaise, lang, true)}। हर एक दिन में एक बार गिना जाता है।`,
          )}
        >
          {(field) => (
            <select {...field} value={form.pays} onChange={(event) => setForm({ ...form, pays: event.target.value })}>
              <option value="both">{t("Views and clicks", "देखना और खोलना")}</option>
              <option value="views">{t("Views only", "केवल देखना")}</option>
              <option value="clicks">{t("Clicks only", "केवल खोलना")}</option>
            </select>
          )}
        </Field>
        <div className={ui.two}>
          {(
            [
              ["budget", t("Budget (₹), at least 100", "बजट (₹), कम से कम 100"), "text"],
              ["daily", t("Most for one day (₹), if you want a limit", "एक दिन की सीमा (₹), अगर चाहिए"), "text"],
              ["from", t("From", "से"), "date"],
              ["to", t("To", "तक"), "date"],
            ] as const
          ).map(([key, label, type]) => (
            <Field key={key} label={label}>
              {(field) => (
                <input
                  {...field}
                  className={ui.input}
                  type={type}
                  required={key !== "daily"}
                  value={form[key]}
                  onChange={(event) => setForm({ ...form, [key]: event.target.value })}
                />
              )}
            </Field>
          ))}
        </div>
        <Problem error={error} lang={lang} />
        <button
          type="submit"
          className={ui.button}
          disabled={busy || !areas.length || budget === null || daily === null || (video?.size ?? 0) > data.videoBytes}
        >
          {t("Save the advert", "विज्ञापन सहेजें")}
        </button>
      </form>
    </section>
  );
}
