"use client";

import { useState } from "react";
import { Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { SectionProps } from "../[[...path]]/page";

interface Expert {
  id: string;
  kind: "lawyer" | "surveyor";
  name: string;
  licence: string;
  paysUs: boolean;
  checkedAt: string;
}

export function Experts({ lang }: SectionProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Expert[] }>("/professionals?state=CG");
  const mine = useLoad<{ items: { id: string; name: string; status: string; createdAt: string }[] }>("/me/referrals");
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
        {data?.items.length === 0 && <p>{t("Nobody is listed yet.", "अभी सूची में कोई नहीं है।")}</p>}
        <ul className={ui.items}>
          {data?.items.map((expert) => (
            <ExpertRow key={expert.id} lang={lang} expert={expert} onAsked={mine.reload} />
          ))}
        </ul>
      </div>
      {mine.data && mine.data.items.length > 0 && (
        <section className={ui.section}>
          <h2>{t("Your requests", "आपके अनुरोध")}</h2>
          <ul className={ui.items}>
            {mine.data.items.map((item) => (
              <li key={item.id}>
                {item.name}, {day(item.createdAt, lang)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function ExpertRow({ lang, expert, onAsked }: { lang: Language; expert: Expert; onAsked: () => void }) {
  const t = pick(lang);
  const [understood, setUnderstood] = useState(false);
  const [asked, setAsked] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <li>
      <strong>{expert.name}</strong>
      <p>
        {expert.kind === "lawyer" ? t("Lawyer", "वकील") : t("Surveyor", "सर्वेयर")}, {t("licence", "लाइसेंस")}{" "}
        {expert.licence}. {t("Licence seen", "लाइसेंस देखा गया")} {day(expert.checkedAt, lang)}
      </p>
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
      <Problem error={error} lang={lang} />
      {asked ? (
        <p role="status">{t("Request sent.", "अनुरोध भेजा गया।")}</p>
      ) : (
        <div>
          <button
            type="button"
            className={`${ui.button} ${ui.quiet}`}
            disabled={busy || (expert.paysUs && !understood)}
            onClick={async () => {
              const body = { professionalId: expert.id, understoodPayment: understood };
              if (await run(() => api("/referrals", { method: "POST", body }))) {
                setAsked(true);
                onAsked();
              }
            }}
          >
            {t("Ask for help", "मदद माँगें")}
          </button>
        </div>
      )}
    </li>
  );
}
