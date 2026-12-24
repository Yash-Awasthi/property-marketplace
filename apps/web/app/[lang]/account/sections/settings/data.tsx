"use client";

import { useState } from "react";
import { Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";

/** Shown only to people whose data was in an incident, in the words written for them. */
export function IncidentNotes({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data } = useLoad<{ items: { number: number; toldAt: string; messageEn: string; messageHi: string }[] }>(
    "/me/incidents",
  );
  if (!data?.items.length) return null;
  return (
    <section className={ui.section}>
      <h2>{t("About the safety of your data", "आपके डेटा की सुरक्षा के बारे में")}</h2>
      {data.items.map((item) => (
        <div key={item.number} className={`${ui.note} ${ui.alarm}`}>
          <p>{lang === "hi" ? item.messageHi : item.messageEn}</p>
          <p className={ui.help}>{dayTime(item.toldAt, lang)}</p>
        </div>
      ))}
    </section>
  );
}

export function Data({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  const [sure, setSure] = useState(false);
  const download = () =>
    run(async () => {
      const copy = await api("/me/data");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([JSON.stringify(copy, null, 2)], { type: "application/json" }));
      link.download = "my-data.json";
      link.click();
      URL.revokeObjectURL(link.href);
    });
  return (
    <section className={ui.section}>
      <h2>{t("Your data", "आपका डेटा")}</h2>
      <Problem error={error} lang={lang} />
      <div>
        <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={download}>
          {t("Download a copy", "प्रति डाउनलोड करें")}
        </button>
      </div>
      <h3>{t("Delete my account", "मेरा खाता मिटाएँ")}</h3>
      <p className={ui.lead}>
        {t(
          "Your offers close at once and your name disappears. The law makes us keep your encrypted number and records of deals for one year. After that they are erased.",
          "आपके प्रस्ताव तुरंत बंद हो जाते हैं और नाम हट जाता है। कानून के अनुसार हमें आपका एन्क्रिप्टेड नंबर और सौदों का रिकॉर्ड एक साल रखना होता है। उसके बाद वे मिट जाते हैं।",
        )}
      </p>
      <label className={ui.tick}>
        <input type="checkbox" checked={sure} onChange={(event) => setSure(event.target.checked)} />
        <span>{t("I understand that this cannot be undone.", "मैं समझता/समझती हूँ कि यह वापस नहीं होगा।")}</span>
      </label>
      <div>
        <button
          type="button"
          className={`${ui.button} ${ui.danger}`}
          disabled={busy || !sure}
          onClick={async () => {
            if (await run(() => api("/me/data-requests", { method: "POST", body: { kind: "delete" } })))
              location.assign(`/${lang}`);
          }}
        >
          {t("Delete my account", "मेरा खाता मिटाएँ")}
        </button>
      </div>
    </section>
  );
}
