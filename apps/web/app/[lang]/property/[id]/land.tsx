import ui from "@/components/ui.module.css";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { LandRecord } from "./parts";
import type { PageData } from "./shown";

export function Land({ property, lang }: { property: PageData; lang: Language }) {
  const t = pick(lang);
  return (
    <>
      {property.rules?.farmlandBuyers && (
        <section className={ui.section}>
          <h2>{t("Who may buy this farmland", "यह खेती की ज़मीन कौन खरीद सकता है")}</h2>
          <p>{property.rules.farmlandBuyers[lang]}</p>
        </section>
      )}
      {!property.preview && <LandRecord lang={lang} id={property.id} />}
    </>
  );
}
