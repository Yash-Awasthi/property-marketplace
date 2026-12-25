"use client";

import { useState } from "react";
import ui from "@/components/ui.module.css";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import { Decide } from "./decide";

/** Asks a second person to give one seller's offer a property of its own. */
export function Separate({ lang, offerId, done }: { lang: Language; offerId: string; done: () => void }) {
  const t = pick(lang);
  const [asked, setAsked] = useState(false);
  if (asked)
    return (
      <p className={ui.note} role="status">
        {t("A second person has to approve it.", "किसी दूसरे व्यक्ति की मंज़ूरी चाहिए।")}
      </p>
    );
  return (
    <details>
      <summary>{t("It is another property", "यह दूसरी संपत्ति है")}</summary>
      <p className={ui.help}>
        {t(
          "The offer moves with its papers and pictures to a new page, made from what this seller wrote.",
          "प्रस्ताव अपने कागज़ों और तस्वीरों के साथ नए पेज पर जाएगा, जो इस विक्रेता की लिखी जानकारी से बनेगा।",
        )}
      </p>
      <Decide
        lang={lang}
        path={`/staff/offers/${offerId}/own-property`}
        done={() => {
          setAsked(true);
          done();
        }}
        choices={[{ label: t("Give it its own property", "इसे अलग संपत्ति दें"), body: {} }]}
      />
    </details>
  );
}
