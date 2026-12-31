"use client";

import { useState } from "react";
import { Badge, Choices, Field, Problem, Waiting } from "@/components/forms";
import { Icon } from "@/components/icon";
import { Nothing } from "@/components/nothing";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { Decide } from "./decide";

interface Listed {
  id: string;
  sponsored: boolean;
  /** Null for a place that the seller paid for on the site. */
  reason: string | null;
  endsAt: string;
  propertyId: string;
  typedAddress: string;
  intent: string;
  seller: string;
  tops: number;
  away: "listing" | "property" | "question" | null;
}

interface Reply {
  most: number;
  days: number;
  picks: Listed[];
  paid: Listed[];
}

type Label = "sponsored" | "suggested";

const labels = (lang: Language): [Label, string][] => {
  const t = pick(lang);
  return [
    ["suggested", t("Suggested: our own choice, never for money", "सुझाई गई: हमारी अपनी पसंद, पैसे लेकर कभी नहीं")],
    ["sponsored", t("Sponsored: somebody pays for it", "प्रायोजित: कोई इसके पैसे देता है")],
  ];
};

/** What stands above the results, and everything an administrator can change about it. `id`: the property to add. */
export function TopPlaces({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<Reply>("/staff/top");
  const { busy, error: refused, run } = useAction();
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const suggested = data.picks.filter((item) => !item.sponsored);
  const sponsored = [...data.picks.filter((item) => item.sponsored), ...data.paid];
  const act = (path: string, method: "PUT" | "DELETE", body?: object) =>
    run(async () => {
      await api(path, { method, body });
      reload();
    });
  const move = (at: number, by: number) => {
    const ids = suggested.map((item) => item.id);
    [ids[at], ids[at + by]] = [ids[at + by]!, ids[at]!];
    return act("/staff/suggested/order", "PUT", { ids });
  };
  const row = (item: Listed, at: number, all: Listed[]) => (
    <li key={item.id}>
      <div className={`${ui.row} ${ui.between}`}>
        <a href={`/${lang}/property/${item.propertyId}`}>{item.typedAddress}</a>
        {!item.sponsored && all.length > 1 && (
          <span className={ui.row}>
            <button
              type="button"
              className={`${ui.button} ${ui.quiet}`}
              disabled={busy || at === 0}
              aria-label={t(`Move up: ${item.typedAddress}`, `ऊपर करें: ${item.typedAddress}`)}
              onClick={() => move(at, -1)}
            >
              <Icon name="arrow-up" />
            </button>
            <button
              type="button"
              className={`${ui.button} ${ui.quiet}`}
              disabled={busy || at === all.length - 1}
              aria-label={t(`Move down: ${item.typedAddress}`, `नीचे करें: ${item.typedAddress}`)}
              onClick={() => move(at, 1)}
            >
              <Icon name="arrow-down" />
            </button>
          </span>
        )}
      </div>
      <p>
        {item.intent === "sale" ? t("For sale", "बिक्री के लिए") : t("For rent", "किराए के लिए")}, {item.seller},{" "}
        {t(`until ${day(item.endsAt, lang)}`, `${day(item.endsAt, lang)} तक`)}.{" "}
        {t(
          `On top ${item.tops} ${item.tops === 1 ? "time" : "times"} in 30 days.`,
          `30 दिनों में ${item.tops} बार सबसे ऊपर दिखी।`,
        )}
      </p>
      {item.away && (
        <p>
          <Badge tone="wait">{t("Not shown now", "अभी नहीं दिखती")}</Badge>{" "}
          {
            {
              listing: t("The listing is not public.", "लिस्टिंग सार्वजनिक नहीं है।"),
              property: t("Contact about the property is paused.", "इस संपत्ति पर संपर्क रोका गया है।"),
              question: t("A question about it is open.", "इसके बारे में एक सवाल की जाँच बाकी है।"),
            }[item.away]
          }
        </p>
      )}
      {item.reason === null ? (
        <p className={ui.help}>
          {t("The seller paid for this place on the site.", "विक्रेता ने साइट पर इस जगह के पैसे दिए हैं।")}
        </p>
      ) : (
        <>
          <p className={ui.help}>{item.reason}</p>
          <Change lang={lang} item={item} days={data.days} done={reload} />
          <div className={ui.row}>
            <button
              type="button"
              className={`${ui.button} ${ui.quiet}`}
              disabled={busy}
              onClick={() => act(`/staff/suggested/${item.id}`, "DELETE")}
            >
              {t("Take it down", "हटाएँ")}
              <span className={ui.hidden}> {item.typedAddress}</span>
            </button>
          </div>
        </>
      )}
    </li>
  );
  return (
    <>
      <p>
        {t(
          `These stand above the results of a search, whatever order the reader picks, and only where they match every filter. At most ${data.most} sponsored and ${data.most} suggested ones show at once.`,
          `ये खोज के नतीजों के ऊपर दिखती हैं, पाठक कोई भी क्रम चुने, और सिर्फ़ वहाँ जहाँ हर फ़िल्टर से मेल खाती हैं। एक बार में ज़्यादा से ज़्यादा ${data.most} प्रायोजित और ${data.most} सुझाई गई दिखती हैं।`,
        )}
      </p>
      <Problem error={refused} lang={lang} />
      <section className={ui.section}>
        <h2>{t("Suggested", "सुझाई गई")}</h2>
        <p className={ui.help}>{t("The first in this list stands first.", "इस सूची में जो पहले है वही पहले दिखती है।")}</p>
        {suggested.length ? (
          <ul className={ui.items}>{suggested.map(row)}</ul>
        ) : (
          <Nothing>
            <p>{t("Nothing is suggested.", "कुछ भी सुझाया नहीं गया है।")}</p>
          </Nothing>
        )}
      </section>
      <section className={ui.section}>
        <h2>{t("Sponsored", "प्रायोजित")}</h2>
        <p className={ui.help}>
          {t("When more match than can show, they take turns.", "जब जगह से ज़्यादा मेल खाती हैं, तो बारी-बारी से दिखती हैं।")}
        </p>
        {sponsored.length ? (
          <ul className={ui.items}>{sponsored.map(row)}</ul>
        ) : (
          <Nothing>
            <p>{t("Nothing is sponsored.", "कुछ भी प्रायोजित नहीं है।")}</p>
          </Nothing>
        )}
      </section>
      <Add lang={lang} id={id} days={data.days} done={reload} />
    </>
  );
}

const whole = (text: string) => (/^\d{1,3}$/.test(text.trim()) ? Number(text) : 0);
const fits = (days: number) => days >= 1 && days <= 365;

function Days({ lang, value, onChange }: { lang: Language; value: string; onChange: (value: string) => void }) {
  const t = pick(lang);
  return (
    <Field label={t("Days from today", "आज से कितने दिन")} help={t("From 1 to 365.", "1 से 365 तक।")}>
      {(field) => (
        <input
          {...field}
          className={ui.input}
          inputMode="numeric"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

function Change({ lang, item, days, done }: { lang: Language; item: Listed; days: number; done: () => void }) {
  const t = pick(lang);
  const [label, setLabel] = useState<Label>(item.sponsored ? "sponsored" : "suggested");
  const [length, setLength] = useState(String(days));
  return (
    <details>
      <summary>{t("Change the label or the days", "लेबल या दिन बदलें")}</summary>
      <div className={ui.stack}>
        <Choices label={t("Label", "लेबल")} value={label} options={labels(lang)} onChange={setLabel} />
        <Days lang={lang} value={length} onChange={setLength} />
        <Decide
          lang={lang}
          path={`/staff/suggested/${item.id}`}
          method="PATCH"
          done={done}
          choices={[
            {
              label: t("Save the change", "बदलाव सहेजें"),
              body: { sponsored: label === "sponsored", days: whole(length) },
              disabled: !fits(whole(length)),
            },
          ]}
        />
      </div>
    </details>
  );
}

function Add({ lang, id, days, done }: { lang: Language; id: string; days: number; done: () => void }) {
  const t = pick(lang);
  const [address, setAddress] = useState(id);
  const [label, setLabel] = useState<Label>("suggested");
  const [length, setLength] = useState(String(days));
  const propertyId = /[0-9a-f]{8}-[0-9a-f-]{27}/.exec(address)?.[0];
  return (
    <section className={ui.section}>
      <h2>{t("Put a property on top", "संपत्ति को सबसे ऊपर रखें")}</h2>
      <Field
        label={t("Address of the property page", "संपत्ति पेज का पता")}
        help={t("Copy it from the browser.", "इसे ब्राउज़र से कॉपी करें।")}
      >
        {(field) => (
          <input
            {...field}
            className={ui.input}
            autoCapitalize="none"
            spellCheck={false}
            value={address}
            onChange={(event) => setAddress(event.target.value)}
          />
        )}
      </Field>
      <Choices label={t("Label", "लेबल")} value={label} options={labels(lang)} onChange={setLabel} />
      <Days lang={lang} value={length} onChange={setLength} />
      <Decide
        lang={lang}
        path="/staff/suggested"
        done={() => {
          setAddress("");
          done();
        }}
        choices={[
          {
            label: t("Put it on top", "सबसे ऊपर रखें"),
            body: { propertyId, sponsored: label === "sponsored", days: whole(length) },
            disabled: !propertyId || !fits(whole(length)),
          },
        ]}
      />
    </section>
  );
}
