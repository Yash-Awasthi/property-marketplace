"use client";

import { useEffect, useState } from "react";
import { Badge, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day, money } from "@/lib/format";
import { pick, reasonText } from "@/lib/text";
import type { SectionProps } from "../section";
import { useShown } from "./more";
import { PayForm } from "./payments";

interface Place {
  id: string;
  offerId: string | null;
  typedAddress: string | null;
  offerStatus: string | null;
  sponsored: boolean;
  /** Set when it is sponsored for only a part of its days. */
  sponsoredUntil: string | null;
  /** Its listing needs no payment now. */
  free: boolean;
  /** The price of its first place. It serves listings that cost no more. */
  worth: number;
  daysWaiting: number;
  paidUntil: string | null;
  stoppedAt: string | null;
  moves: number;
  canEnd: boolean;
  /** Whether days of an earlier payment are left after the money of the last one went back. */
  stays: boolean;
  /** How often it stood above the results in 30 days. Only for a sponsored place. */
  tops: number | null;
}
interface Reply {
  start: string | null;
  graceDays: number;
  moves: number;
  places: Place[];
  waiting: {
    offerId: string;
    typedAddress: string;
    status: string;
    closedReason: string | null;
    sponsoredPaise: number;
    tiers: { from: number; paise: number }[];
  }[];
}
interface Wish {
  offerId?: string;
  placeId?: string;
  sponsored: boolean;
  onlyExtra?: boolean;
}
interface Quote {
  lines: {
    offerId: string | null;
    placeId: string | null;
    typedAddress: string | null;
    days: number;
    paise: number;
    sponsored: boolean;
    others: number | null;
  }[];
  total: number;
  taxPercent: number;
}

const OVER = ["closed", "expired", "removed"];

export function Places({ lang }: SectionProps) {
  const t = pick(lang);
  const { data, error: fault, reload } = useLoad<Reply>("/me/places");
  const [chosen, setChosen] = useState<Record<string, Wish>>({});
  const [quote, setQuote] = useState<Quote | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [back, setBack] = useState<number | null>(null);
  const asked = useAction();
  const { busy, error, run } = useAction();
  const wishes = Object.values(chosen);
  const key = JSON.stringify(wishes);
  const places = useShown(lang, data?.places);
  const waiting = useShown(lang, data?.waiting);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the price is asked for when the choice changes
  useEffect(() => {
    setQuote(null);
    if (!wishes.length) return;
    let old = false;
    const timer = setTimeout(
      () =>
        asked.run(async () => {
          const reply = await api<Quote>("/me/places/quote", { method: "POST", body: { wishes } });
          if (!old) setQuote(reply);
        }),
      300,
    );
    return () => {
      old = true;
      clearTimeout(timer);
    };
  }, [key]);
  if (!data) return <Waiting error={fault} lang={lang} retry={reload} />;
  const choose = (id: string, wish: Wish | null) => {
    const next = { ...chosen };
    if (wish) next[id] = wish;
    else delete next[id];
    setPaying(null);
    setChosen(next);
  };
  const buy = () =>
    run(async () => {
      const { payment } = await api<{ payment: { id: string } }>("/me/places/orders", {
        method: "POST",
        body: { wishes, total: quote!.total },
      });
      setPaying(payment.id);
    });
  const end = (id: string) =>
    run(async () => {
      const { refundPaise } = await api<{ refundPaise: number }>(`/me/places/${id}`, { method: "DELETE" });
      setBack(refundPaise);
      choose(id, null);
      reload();
    });
  const move = (id: string, offerId: string) =>
    run(async () => {
      await api(`/me/places/${id}/listing`, { method: "PUT", body: { offerId } });
      reload();
    });
  const now = Date.now();
  /** The choice of a listing or place, and whether it is to be sponsored. */
  const pickBox = (id: string, wish: Wish, label: string, address: string | null) => (
    <>
      <label>
        <input
          type="checkbox"
          checked={Boolean(chosen[id])}
          onChange={(event) => choose(id, event.target.checked ? wish : null)}
        />{" "}
        {label}
        <span className={ui.hidden}> {address}</span>
      </label>
      {chosen[id] && !chosen[id].onlyExtra && (
        <label>
          <input
            type="checkbox"
            checked={chosen[id].sponsored}
            onChange={(event) => choose(id, { ...chosen[id]!, sponsored: event.target.checked })}
          />{" "}
          {t("Sponsored", "प्रायोजित")}
          <span className={ui.hidden}> {address}</span>
        </label>
      )}
      {chosen[id]?.sponsored && (
        <p className={ui.help}>
          {t(
            "It takes turns above the search results, with your name. On the page of the property the owner stays first.",
            "यह खोज के नतीजों के ऊपर बारी-बारी से आपके नाम के साथ दिखेगी। संपत्ति के पेज पर मालिक ही सबसे पहले रहेगा।",
          )}
        </p>
      )}
    </>
  );
  return (
    <>
      <h1>{t("Places of listings", "लिस्टिंग की जगहें")}</h1>
      {data.start ? (
        <p className={ui.lead}>
          {new Date(data.start).getTime() > now
            ? t(
                `Listings are free until ${day(data.start, lang)}. From then each public one needs a paid place.`,
                `${day(data.start, lang)} तक लिस्टिंग मुफ़्त है। उसके बाद हर सार्वजनिक लिस्टिंग के लिए भुगतान वाली जगह चाहिए।`,
              )
            : t(
                "Each public listing needs a paid place for 30 days.",
                "हर सार्वजनिक लिस्टिंग के लिए 30 दिन की भुगतान वाली जगह चाहिए।",
              )}{" "}
          <a href={`/${lang}/listing-prices`}>{t("All prices and rules", "सभी कीमतें और नियम")}</a>
        </p>
      ) : (
        <p className={ui.lead}>{t("Listing is free now.", "लिस्टिंग अभी मुफ़्त है।")}</p>
      )}
      <Problem error={error} lang={lang} />
      {back !== null && (
        <p className={`${ui.note} ${ui.good}`} role="status">
          {t(`${money(back, lang, true)} goes back to you.`, `${money(back, lang, true)} आपको वापस मिलेंगे।`)}
        </p>
      )}

      {data.waiting.length > 0 && (
        <section className={ui.section}>
          <h2>{t("Listings without a place", "बिना जगह की लिस्टिंग")}</h2>
          <ul className={ui.items}>
            {waiting.shown.map((item) => (
              <li key={item.offerId}>
                <a href={`/${lang}/account/offers/${item.offerId}`}>{item.typedAddress}</a>
                {item.closedReason === "unpaid" && <p>{reasonText(lang, "unpaid")}</p>}
                <div className={ui.row}>
                  {pickBox(
                    item.offerId,
                    { offerId: item.offerId, sponsored: false },
                    t("Pay for a place", "जगह का भुगतान करें"),
                    item.typedAddress,
                  )}
                </div>
              </li>
            ))}
          </ul>
          {waiting.more}
        </section>
      )}

      <section className={ui.section}>
        <h2>{t("Your places", "आपकी जगहें")}</h2>
        {data.places.length === 0 && <p>{t("You have no paid place.", "आपकी कोई भुगतान वाली जगह नहीं है।")}</p>}
        <ul className={ui.items}>
          {places.shown.map((place) => {
            const free = !place.offerId || OVER.includes(place.offerStatus ?? "");
            const over = place.paidUntil !== null && new Date(place.paidUntil).getTime() < now;
            const others = data.waiting.filter(
              (item) => item.offerId !== place.offerId && item.tiers[0]!.paise <= place.worth,
            );
            return (
              <li key={place.id}>
                <div className={`${ui.row} ${ui.between}`}>
                  <strong>{free ? t("Free for another listing", "दूसरी लिस्टिंग के लिए खाली") : place.typedAddress}</strong>
                  {place.sponsored && <Badge>{t("Sponsored", "प्रायोजित")}</Badge>}
                </div>
                <p>
                  {place.paidUntil === null
                    ? t(
                        `${place.daysWaiting} paid days begin when the listing goes live.`,
                        `भुगतान वाले ${place.daysWaiting} दिन लिस्टिंग दिखने पर शुरू होंगे।`,
                      )
                    : over
                      ? t(`Ended on ${day(place.paidUntil, lang)}.`, `${day(place.paidUntil, lang)} को खत्म हुई।`)
                      : t(
                          `Paid until ${day(place.paidUntil, lang)}.`,
                          `${day(place.paidUntil, lang)} तक भुगतान हो चुका है।`,
                        )}{" "}
                  {place.stoppedAt &&
                    t(
                      "The days stand still while the listing is hidden for a check.",
                      "जाँच के लिए छिपे रहने तक दिन रुके हैं।",
                    )}{" "}
                  {place.sponsoredUntil &&
                    t(
                      `Sponsored until ${day(place.sponsoredUntil, lang)}.`,
                      `${day(place.sponsoredUntil, lang)} तक प्रायोजित।`,
                    )}{" "}
                  {place.free && t("Listing it is free now.", "इसकी लिस्टिंग अभी मुफ़्त है।")}{" "}
                  {place.tops !== null &&
                    !free &&
                    t(
                      `Stood above the results ${place.tops} ${place.tops === 1 ? "time" : "times"} in 30 days.`,
                      `30 दिनों में ${place.tops} बार नतीजों के ऊपर दिखी।`,
                    )}
                </p>
                <div className={ui.row}>
                  {place.paidUntil !== null &&
                    !place.free &&
                    !chosen[`extra-${place.id}`] &&
                    pickBox(
                      place.id,
                      { placeId: place.id, sponsored: place.sponsored && !place.sponsoredUntil },
                      t("Pay for more days", "और दिनों का भुगतान करें"),
                      place.typedAddress,
                    )}
                  {place.paidUntil !== null &&
                    !over &&
                    !free &&
                    !place.free &&
                    (!place.sponsored || place.sponsoredUntil) &&
                    !chosen[place.id] &&
                    pickBox(
                      `extra-${place.id}`,
                      { placeId: place.id, sponsored: true, onlyExtra: true },
                      place.sponsored
                        ? t("Sponsored for all of its days", "सभी दिनों के लिए प्रायोजित")
                        : t("Make it sponsored now", "अभी प्रायोजित करें"),
                      place.typedAddress,
                    )}
                </div>
                {!over && others.length > 0 && (free || place.moves < data.moves) && (
                  <label className={ui.field}>
                    {free
                      ? t("Use it for", "इसे इसके लिए लगाएँ")
                      : t(
                          `Give it to another listing (${data.moves - place.moves} left)`,
                          `दूसरी लिस्टिंग को दें (${data.moves - place.moves} बार और)`,
                        )}
                    <select
                      className={ui.input}
                      value=""
                      disabled={busy}
                      onChange={(event) => event.target.value && move(place.id, event.target.value)}
                    >
                      <option value="">{t("Choose", "चुनें")}</option>
                      {others.map((item) => (
                        <option key={item.offerId} value={item.offerId}>
                          {item.typedAddress}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {place.canEnd && (
                  <p>
                    {place.stays &&
                      t(
                        "The days of earlier payments stay, only the last ones go.",
                        "पहले के भुगतान वाले दिन रहेंगे, सिर्फ़ आखिरी वाले हटेंगे।",
                      )}{" "}
                    <button
                      type="button"
                      data-hold=""
                      className={`${ui.button} ${ui.danger}`}
                      disabled={busy}
                      onClick={() => end(place.id)}
                    >
                      {place.stays
                        ? t("Take back the last payment", "आखिरी भुगतान वापस लें")
                        : t("End it and get the money back", "समाप्त करें और पैसे वापस लें")}
                    </button>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
        {places.more}
      </section>

      {wishes.length > 0 && (
        <section className={ui.section} aria-live="polite">
          <h2>{t("What it costs", "कितना लगेगा")}</h2>
          <Problem error={asked.error} lang={lang} />
          {quote && (
            <>
              <ul className={ui.items}>
                {quote.lines.map((line) => (
                  <li key={line.offerId ?? line.placeId}>
                    {line.typedAddress ?? t("Free place", "खाली जगह")}: {t(`${line.days} days`, `${line.days} दिन`)},{" "}
                    {money(line.paise, lang, true)}
                    {line.sponsored && `, ${t("sponsored", "प्रायोजित")}`}
                    {line.others !== null && (
                      <p className={ui.help}>
                        {t(
                          `${line.others} other sponsored listings of this kind share the three places on top in this city.`,
                          `इस शहर में ऊपर की तीन जगहें इस तरह की ${line.others} और प्रायोजित लिस्टिंग के साथ बँटती हैं।`,
                        )}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
              <p>
                <strong>
                  {t("Total", "कुल")} {money(quote.total, lang, true)}
                </strong>{" "}
                {quote.taxPercent > 0
                  ? t(`with ${quote.taxPercent}% GST`, `${quote.taxPercent}% GST के साथ`)
                  : t("No tax is added.", "कोई टैक्स नहीं जुड़ता।")}
              </p>
              {paying ? (
                <PayForm lang={lang} id={paying} />
              ) : (
                <button type="button" className={ui.button} disabled={busy} onClick={buy}>
                  {t("Go on to pay", "भुगतान के लिए आगे बढ़ें")}
                </button>
              )}
              <p className={ui.help}>
                {t(
                  "It does not renew by itself. We remind you 10, 3 and 1 days before the end.",
                  "यह अपने आप रिन्यू नहीं होता। हम खत्म होने से 10, 3 और 1 दिन पहले याद दिलाते हैं।",
                )}
              </p>
            </>
          )}
        </section>
      )}
    </>
  );
}
