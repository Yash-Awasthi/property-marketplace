"use client";

import { useEffect, useState } from "react";
import { Badge, Field, Problem, toneOf, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, statusName } from "@/lib/text";
import type { SectionProps } from "../[[...path]]/page";
import { useShown } from "./more";

interface Expert {
  id: string;
  kind: "lawyer" | "surveyor";
  name: string;
  licence: string;
  paysUs: boolean;
  checkedAt: string;
}

interface Referral {
  id: string;
  name: string;
  status: string;
  createdAt: string;
  answerEndsAt: string | null;
}

const STATE_NAMES: Record<string, [string, string]> = {
  AN: ["Andaman and Nicobar Islands", "अंडमान और निकोबार द्वीपसमूह"],
  AP: ["Andhra Pradesh", "आंध्र प्रदेश"],
  AR: ["Arunachal Pradesh", "अरुणाचल प्रदेश"],
  AS: ["Assam", "असम"],
  BR: ["Bihar", "बिहार"],
  CG: ["Chhattisgarh", "छत्तीसगढ़"],
  CH: ["Chandigarh", "चंडीगढ़"],
  DL: ["Delhi", "दिल्ली"],
  DN: ["Dadra and Nagar Haveli and Daman and Diu", "दादरा और नगर हवेली और दमन और दीव"],
  GA: ["Goa", "गोवा"],
  GJ: ["Gujarat", "गुजरात"],
  HP: ["Himachal Pradesh", "हिमाचल प्रदेश"],
  HR: ["Haryana", "हरियाणा"],
  JH: ["Jharkhand", "झारखंड"],
  JK: ["Jammu and Kashmir", "जम्मू और कश्मीर"],
  KA: ["Karnataka", "कर्नाटक"],
  KL: ["Kerala", "केरल"],
  LA: ["Ladakh", "लद्दाख"],
  LD: ["Lakshadweep", "लक्षद्वीप"],
  MH: ["Maharashtra", "महाराष्ट्र"],
  ML: ["Meghalaya", "मेघालय"],
  MN: ["Manipur", "मणिपुर"],
  MP: ["Madhya Pradesh", "मध्य प्रदेश"],
  MZ: ["Mizoram", "मिज़ोरम"],
  NL: ["Nagaland", "नागालैंड"],
  OD: ["Odisha", "ओडिशा"],
  PB: ["Punjab", "पंजाब"],
  PY: ["Puducherry", "पुडुचेरी"],
  RJ: ["Rajasthan", "राजस्थान"],
  SK: ["Sikkim", "सिक्किम"],
  TN: ["Tamil Nadu", "तमिलनाडु"],
  TR: ["Tripura", "त्रिपुरा"],
  TS: ["Telangana", "तेलंगाना"],
  UK: ["Uttarakhand", "उत्तराखंड"],
  UP: ["Uttar Pradesh", "उत्तर प्रदेश"],
  WB: ["West Bengal", "पश्चिम बंगाल"],
};

export function Experts({ lang }: SectionProps) {
  const t = pick(lang);
  const [state, setState] = useState("CG");
  const { data, error, reload } = useLoad<{ items: Expert[]; states: string[] }>(`/professionals?state=${state}`);
  const mine = useLoad<{ items: Referral[] }>("/me/referrals");
  const experts = useShown(lang, data?.items);
  const requests = useShown(lang, mine.data?.items);
  useEffect(() => {
    if (data?.states.length && !data.states.includes(state)) setState(data.states[0]!);
  }, [data, state]);
  const stateName = (code: string) => (STATE_NAMES[code] ? t(...STATE_NAMES[code]) : code);
  return (
    <>
      <h1>{t("Lawyers and surveyors", "वकील और सर्वेयर")}</h1>
      <p className={ui.lead}>
        {t(
          "Have papers read and land measured before you pay. You are free to choose anyone, here or elsewhere.",
          "पैसे देने से पहले कागज़ पढ़वाएँ और ज़मीन नपवाएँ। आप यहाँ से या कहीं और से किसी को भी चुन सकते हैं।",
        )}
      </p>
      <div className={ui.section}>
        {!data && <Waiting error={error} lang={lang} retry={reload} />}
        {data && data.states.length === 0 && <p>{t("Nobody is listed yet.", "अभी सूची में कोई नहीं है।")}</p>}
        {data && data.states.length > 0 && (
          <Field label={t("State", "राज्य")}>
            {(field) => (
              <select {...field} value={state} onChange={(event) => setState(event.target.value)}>
                {data.states.map((code) => (
                  <option key={code} value={code}>
                    {stateName(code)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <ul className={ui.items}>
          {experts.shown.map((expert) => (
            <ExpertRow key={expert.id} lang={lang} expert={expert} onAsked={mine.reload} />
          ))}
        </ul>
        {experts.more}
      </div>
      <section className={ui.section}>
        <h2>{t("Your requests", "आपके अनुरोध")}</h2>
        {!mine.data && <Waiting error={mine.error} lang={lang} retry={mine.reload} />}
        {mine.data?.items.length === 0 && <p>{t("You have not asked anyone yet.", "आपने अभी किसी से नहीं पूछा।")}</p>}
        <ul className={ui.items}>
          {requests.shown.map((item) => (
            <li key={item.id}>
              <div className={`${ui.row} ${ui.between}`}>
                <strong>{item.name}</strong>
                <Badge tone={toneOf(item.status)}>{statusName(lang, item.status)}</Badge>
              </div>
              <p className={ui.help}>
                {day(item.createdAt, lang)}
                {item.status === "requested" &&
                  item.answerEndsAt &&
                  t(
                    `. An answer is possible until ${day(item.answerEndsAt, lang)}`,
                    `। ${day(item.answerEndsAt, lang)} तक जवाब आ सकता है`,
                  )}
              </p>
            </li>
          ))}
        </ul>
        {requests.more}
      </section>
    </>
  );
}

function ExpertRow({ lang, expert, onAsked }: { lang: Language; expert: Expert; onAsked: () => void }) {
  const t = pick(lang);
  const [understood, setUnderstood] = useState(false);
  const [consent, setConsent] = useState(false);
  const [asked, setAsked] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <li>
      <strong>{expert.name}</strong>
      <p>
        {expert.kind === "lawyer" ? t("Lawyer", "वकील") : t("Surveyor", "सर्वेयर")}, {t("licence", "लाइसेंस")}{" "}
        {expert.licence}. {t("Licence seen", "लाइसेंस देखा गया")} {day(expert.checkedAt, lang)}
      </p>
      {asked ? (
        <p role="status">{t("Request sent.", "अनुरोध भेजा गया।")}</p>
      ) : (
        <div className={ui.stack}>
          {expert.paysUs && (
            <label className={ui.tick}>
              <input type="checkbox" checked={understood} onChange={(event) => setUnderstood(event.target.checked)} />
              <span>
                {t(
                  "I know that this person pays this site when I ask them.",
                  "मुझे पता है कि मेरे पूछने पर यह व्यक्ति इस साइट को भुगतान करता है।",
                )}
              </span>
            </label>
          )}
          <label className={ui.tick}>
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
            <span>
              {t(
                "Send my request to this person. They see my name at once, and my phone number and email only if they accept.",
                "मेरा अनुरोध इस व्यक्ति को भेजें। मेरा नाम उन्हें तुरंत दिखेगा, फ़ोन नंबर और ईमेल उनके हाँ कहने पर ही।",
              )}
            </span>
          </label>
          <Problem error={error} lang={lang} />
          <div>
            <button
              type="button"
              className={`${ui.button} ${ui.quiet}`}
              disabled={busy || !consent || (expert.paysUs && !understood)}
              onClick={async () => {
                const body = { professionalId: expert.id, understoodPayment: understood, consent };
                if (await run(() => api("/referrals", { method: "POST", body }))) {
                  setAsked(true);
                  onAsked();
                }
              }}
            >
              {t("Ask for help", "मदद माँगें")}
              <span className={ui.hidden}> {expert.name}</span>
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
