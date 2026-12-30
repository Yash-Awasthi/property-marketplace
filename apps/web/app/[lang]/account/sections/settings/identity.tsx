"use client";

import { useState } from "react";
import { DocumentUpload } from "@/components/document-upload";
import { Badge, Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { checkName, pick } from "@/lib/text";
import type { CheckState, Me } from "@/lib/types";

const STATES: Record<CheckState, { en: string; hi: string; tone: "good" | "wait" | "bad" }> = {
  waiting: { en: "Waiting", hi: "बाकी", tone: "wait" },
  passed: { en: "Passed", hi: "सही", tone: "good" },
  ends_soon: { en: "Ends soon", hi: "जल्द समाप्त", tone: "wait" },
  ended: { en: "Ended", hi: "समाप्त", tone: "bad" },
  failed: { en: "Not passed", hi: "सही नहीं", tone: "bad" },
  revoked: { en: "Withdrawn", hi: "वापस लिया", tone: "bad" },
};

interface Company {
  open: boolean;
  state: "none" | "waiting" | "card_needed";
  consent: { version: string; text: string };
}

export function Identity({ lang, me, reload }: { lang: Language; me: Me; reload: () => void }) {
  const t = pick(lang);
  const state = me.checks.find((item) => item.kind === "identity")?.state;
  const company = useLoad<Company>("/me/identity-check");
  const at = company.data?.state ?? "none";
  const changed = () => {
    company.reload();
    reload();
  };
  return (
    <section className={ui.section} id="identity">
      <h2>{t("Identity check", "पहचान की जाँच")}</h2>
      <p className={ui.lead}>
        {t(
          "Needed before calls, visits and selling. Any government identity card works, and Aadhaar is not required.",
          "कॉल, विज़िट और बेचने से पहले ज़रूरी। कोई भी सरकारी पहचान पत्र चलेगा, आधार ज़रूरी नहीं।",
        )}
      </p>
      {me.checks.length > 0 && (
        <ul className={ui.items}>
          {me.checks.map((item) => {
            const shown = item.state && STATES[item.state];
            return (
              <li key={item.kind}>
                <div className={`${ui.row} ${ui.between}`}>
                  <strong>{checkName(lang, item.kind)}</strong>
                  {shown && <Badge tone={shown.tone}>{t(shown.en, shown.hi)}</Badge>}
                </div>
                {item.expiresAt && (item.state === "passed" || item.state === "ends_soon") && (
                  <p className={ui.help}>
                    {t("Valid until", "कब तक मान्य")} {day(item.expiresAt, lang)}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {state === "ends_soon" && (
        <p>{t("Send your card again to renew the check.", "जाँच दोबारा कराने के लिए अपना पहचान पत्र फिर भेजें।")}</p>
      )}
      {(state === "ended" || state === "revoked" || state === "failed") && (
        <p>{t("Send your card again.", "अपना पहचान पत्र फिर भेजें।")}</p>
      )}
      {at === "card_needed" && (
        <p>
          {t(
            "A person has to check this. Send your card, so that they can compare.",
            "इसे किसी व्यक्ति को जाँचना होगा। मिलान के लिए अपना पहचान पत्र भेजें।",
          )}
        </p>
      )}
      {company.data?.open && at !== "card_needed" && state !== "passed" && (
        <ByCompany lang={lang} company={company.data} changed={changed} />
      )}
      {state !== "passed" && (state !== "waiting" || at !== "none") && (
        <>
          {company.data?.open && at !== "card_needed" && (
            <h3>{t("Or send your card to a person", "या अपना पहचान पत्र किसी व्यक्ति को भेजें")}</h3>
          )}
          <DocumentUpload
            lang={lang}
            kind="identity"
            label={t("Identity card", "पहचान पत्र")}
            onUploaded={async (documentId) => {
              await api("/me/verifications", { method: "POST", body: { kind: "identity", documentId } });
              changed();
            }}
          />
        </>
      )}
    </section>
  );
}

function ByCompany({ lang, company, changed }: { lang: Language; company: Company; changed: () => void }) {
  const t = pick(lang);
  const [agreed, setAgreed] = useState(false);
  const [silent, setSilent] = useState(false);
  const { busy, error, run } = useAction();
  const start = async () => {
    const answer = await run(() =>
      api<{ url: string | null; unavailable: boolean }>("/me/identity-check", {
        method: "POST",
        body: { consent: true, consentVersion: company.consent.version },
      }),
    );
    if (!answer) return;
    setSilent(answer.unavailable);
    if (answer.url) window.location.assign(answer.url);
    else changed();
  };
  const look = async () => {
    const answer = await run(() => api<{ reached: boolean }>("/me/identity-check/refresh", { method: "POST" }));
    if (!answer) return;
    setSilent(!answer.reached);
    changed();
  };
  return (
    <div className={ui.stack}>
      <h3>{t("Check through an identity company", "पहचान कंपनी से जाँच")}</h3>
      <p>
        {t(
          "You show your identity card to the company on its own page. From us it gets only a number for this check, your language and the address to bring you back to. It tells us whether the card passed, the name on it and a reference. We compare the name with your account, to know that the card is yours. We keep the result, the date, the reference and how sure the check is. We do not keep the card, its number or its picture.",
          "आप अपना पहचान पत्र कंपनी के अपने पेज पर उसे दिखाते हैं। हमसे उसे सिर्फ़ इस जाँच का एक नंबर, आपकी भाषा और आपको वापस लाने का पता मिलता है। वह हमें बताती है कि कार्ड सही निकला या नहीं, उस पर लिखा नाम और एक संदर्भ। कार्ड आपका ही है, यह जानने के लिए हम नाम को आपके खाते से मिलाते हैं। हम नतीजा, तारीख, संदर्भ और जाँच कितनी पक्की है, यही रखते हैं। कार्ड, उसका नंबर या उसकी तस्वीर नहीं रखते।",
        )}
      </p>
      {company.state === "waiting" ? (
        <>
          <p>{t("We are waiting for the answer of the company.", "कंपनी के जवाब का इंतज़ार है।")}</p>
          <div>
            <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={look}>
              {t("Look for the answer", "जवाब देखें")}
            </button>
          </div>
        </>
      ) : (
        <>
          <label className={ui.tick}>
            <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
            <span>{company.consent.text}</span>
          </label>
          <div>
            <button type="button" className={ui.button} disabled={busy || !agreed} onClick={start}>
              {t("Go to the company", "कंपनी के पेज पर जाएँ")}
            </button>
          </div>
        </>
      )}
      {silent && (
        <p role="status">
          {t(
            "The company does not answer now. You can send your card to a person instead.",
            "कंपनी अभी जवाब नहीं दे रही। आप अपना कार्ड किसी व्यक्ति को भेज सकते हैं।",
          )}
        </p>
      )}
      <Problem error={error} lang={lang} />
    </div>
  );
}
