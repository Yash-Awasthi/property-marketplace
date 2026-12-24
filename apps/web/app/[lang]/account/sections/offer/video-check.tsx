"use client";

import { useState } from "react";
import { Field } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { checkName, pick } from "@/lib/text";
import type { OwnOffer } from "@/lib/types";

export function Appointments({
  lang,
  offer,
  land,
  act,
  busy,
}: {
  lang: Language;
  offer: OwnOffer;
  land: boolean;
  act: (path: string, body?: object) => void;
  busy: boolean;
}) {
  const t = pick(lang);
  return (
    <>
      {land && !offer.checks.some((check) => check.kind === "live_video" && check.result === "passed") && (
        <Appointment
          lang={lang}
          title={checkName(lang, "live_video")}
          label={t("When can you walk the boundary with us on video?", "आप वीडियो पर हमारे साथ सीमा कब चल सकते हैं?")}
          help={t(
            "Every piece of vacant land needs this once. It takes about 15 minutes.",
            "हर खाली ज़मीन के लिए यह एक बार ज़रूरी है। लगभग 15 मिनट लगते हैं।",
          )}
          ask={(at) => act("live-video", { at })}
          busy={busy}
        />
      )}
      <Appointment
        lang={lang}
        title={t("Visit by our staff", "हमारे कर्मचारी की विज़िट")}
        label={t("When may our staff see the place?", "हमारे कर्मचारी जगह कब देख सकते हैं?")}
        help={t(
          "Optional and free. Buyers then see dated photos and that the place was confirmed.",
          "वैकल्पिक और मुफ़्त। फिर खरीदार तारीख वाली फ़ोटो और जगह की पुष्टि देखते हैं।",
        )}
        ask={(at) => act("site-visits", { at })}
        busy={busy}
      />
    </>
  );
}

function Appointment({
  lang,
  title,
  label,
  help,
  ask,
  busy,
}: {
  lang: Language;
  title: string;
  label: string;
  help: string;
  ask: (at: string) => void;
  busy: boolean;
}) {
  const t = pick(lang);
  const [at, setAt] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  return (
    <form
      className={ui.stack}
      onSubmit={(event) => {
        event.preventDefault();
        const time = new Date(at).toISOString();
        ask(time);
        setAsked(time);
      }}
    >
      <h3>{title}</h3>
      <Field label={label} help={help}>
        {(field) => (
          <input
            {...field}
            className={ui.input}
            type="datetime-local"
            required
            value={at}
            onChange={(event) => setAt(event.target.value)}
          />
        )}
      </Field>
      <button type="submit" className={`${ui.button} ${ui.quiet}`} disabled={busy}>
        {t("Ask for this time", "यह समय माँगें")}
      </button>
      {asked && (
        <p role="status">
          {t("Asked for", "माँगा गया समय")} {dayTime(asked, lang)}
        </p>
      )}
    </form>
  );
}
