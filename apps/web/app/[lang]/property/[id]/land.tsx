import ui from "@/components/ui.module.css";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { Property } from "@/lib/types";
import { LandRecord } from "./parts";

export function Land({ property, lang }: { property: Property; lang: Language }) {
  const t = pick(lang);
  return (
    <>
      {property.rules?.farmlandBuyers && (
        <section className={ui.section}>
          <h2>{t("Who may buy this farmland", "यह खेती की ज़मीन कौन खरीद सकता है")}</h2>
          <p>{property.rules.farmlandBuyers[lang]}</p>
        </section>
      )}
      <LandRecord lang={lang} id={property.id} />
    </>
  );
}
