import type { ReactNode } from "react";
import ui from "@/components/ui.module.css";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { PageData } from "./shown";

export function Land({ property, lang, record }: { property: PageData; lang: Language; record: ReactNode }) {
  const t = pick(lang);
  return (
    <>
      {property.rules?.farmlandBuyers && (
        <section className={ui.section}>
          <h2>{t("Who may buy this farmland", "यह खेती की ज़मीन कौन खरीद सकता है")}</h2>
          <p>{property.rules.farmlandBuyers[lang]}</p>
        </section>
      )}
      {!property.preview && record}
    </>
  );
}
