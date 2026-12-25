"use client";

import { useState } from "react";
import { Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { PageData } from "../../../property/[id]/shown";
import { PropertyView } from "../../../property/[id]/view";

/** The page as a buyer would see it if this offer were public now. */
export function Preview({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const [shown, setShown] = useState(false);
  return (
    <section className={ui.section}>
      <button
        type="button"
        className={`${ui.button} ${ui.quiet}`}
        aria-expanded={shown}
        onClick={() => setShown(!shown)}
      >
        {shown ? t("Close the preview", "झलक बंद करें") : t("See what buyers will see", "देखें कि खरीदार क्या देखेंगे")}
      </button>
      {shown && <Page lang={lang} id={id} />}
    </section>
  );
}

function Page({ lang, id }: { lang: Language; id: string }) {
  const { data, error, reload } = useLoad<PageData>(`/offers/${id}/preview`);
  const t = pick(lang);
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  return (
    <div className={ui.note}>
      <p className={ui.help}>{t("A preview. Only you can see this.", "यह केवल झलक है। इसे सिर्फ़ आप देख सकते हैं।")}</p>
      <PropertyView property={data} lang={lang} />
    </div>
  );
}
