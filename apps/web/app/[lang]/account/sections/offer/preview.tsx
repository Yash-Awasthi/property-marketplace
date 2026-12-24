"use client";

import { useState } from "react";
import { Waiting } from "@/components/forms";
import { Gallery } from "@/components/gallery";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import { area, money } from "@/lib/format";
import type { Language } from "@/lib/site";
import { checkName, pick, roleName, typeName } from "@/lib/text";
import type { Property, Seller } from "@/lib/types";
import { Facts } from "../../../property/[id]/facts";
import { PropertyMap } from "../../../property/[id]/parts";

type Reply = Omit<Property, "sellers"> & {
  exactPlace: boolean;
  sellers: (Omit<Seller, "pricePaise"> & { pricePaise: number | null })[];
};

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
  const t = pick(lang);
  const { data, error, reload } = useLoad<Reply>(`/offers/${id}/preview`);
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const seller = data.sellers[0]!;
  const place = (lang === "hi" && data.nameHi) || data.nameEn;
  const title = `${typeName(lang, data.type)}, ${place}`;
  const terms: [string, number | null][] = [
    [seller.intent === "rent" ? t("Rent a month", "किराया प्रति माह") : t("Price", "कीमत"), seller.pricePaise],
    [t("Deposit", "जमा राशि"), seller.depositPaise],
    [t("Maintenance a month", "रखरखाव प्रति माह"), seller.maintenancePaise],
    [t("Brokerage the buyer pays", "ग्राहक से ब्रोकरेज"), seller.brokeragePaise],
  ];
  const proofs = [...seller.checks, ...seller.authority].map((item) => checkName(lang, item.kind));
  return (
    <div className={`${ui.note} ${ui.stack}`}>
      <p className={ui.help}>{t("A preview. Only you can see this.", "यह केवल झलक है। इसे सिर्फ़ आप देख सकते हैं।")}</p>
      <h2>{title}</h2>
      <p>
        {data.typedAddress}, {area(data.areaSqft, lang, data.type === "farmland")}
      </p>
      {data.media.length > 0 && <Gallery media={data.media} title={title} lang={lang} />}
      <dl className={ui.facts}>
        {terms.map(
          ([name, paise]) =>
            paise !== null && (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{money(paise, lang, true)}</dd>
              </div>
            ),
        )}
      </dl>
      <p>
        <strong>{seller.name}</strong>, {roleName(lang, seller.role)}
      </p>
      {seller.description && <p>{seller.description}</p>}
      <p>
        {proofs.length
          ? `${t("Passed checks:", "सही रही जाँचें:")} ${proofs.join(", ")}`
          : t("No check has passed yet.", "अभी कोई जाँच सही नहीं हुई है।")}
      </p>
      <Facts property={{ ...data, sellers: [] }} lang={lang} />
      {data.exactPlace ? (
        <PropertyMap
          lang={lang}
          at={[data.longitude, data.latitude]}
          shape={data.boundaryGeojson?.coordinates[0]?.slice(0, -1) ?? []}
        />
      ) : (
        <p>{t("Buyers see only the locality, not the exact place.", "खरीदार केवल इलाका देखते हैं, सही जगह नहीं।")}</p>
      )}
    </div>
  );
}
