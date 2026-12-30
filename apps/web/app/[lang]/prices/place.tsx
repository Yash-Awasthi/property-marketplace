"use client";

import { useState } from "react";
import { Picker } from "@/components/picker";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import styles from "./prices.module.css";

export interface District {
  id: string;
  stateId: string;
  nameEn: string;
  nameHi: string | null;
}
export interface Districts {
  states: { id: string; nameEn: string; nameHi: string | null }[];
  districts: District[];
}

/** State and district. A choice opens the prices there; src/prices.ts brings them without a new page. */
export function PricePlace({ lang, places, chosen }: { lang: Language; places: Districts; chosen: string }) {
  const t = pick(lang);
  const [district, setDistrict] = useState(chosen);
  const [state, setState] = useState(
    places.districts.find(({ id }) => id === chosen)?.stateId ?? places.states[0]?.id ?? "",
  );
  const said = (item: { nameEn: string; nameHi: string | null }) => (lang === "hi" && item.nameHi) || item.nameEn;
  const none = t("Nothing with this name.", "इस नाम से कुछ नहीं मिला।");
  return (
    <div className={styles.pickers}>
      <Picker
        label={t("State", "राज्य")}
        value={state}
        choices={places.states.map((item) => ({
          value: item.id,
          text: said(item),
          also: `${item.nameEn} ${item.nameHi ?? ""}`,
        }))}
        find={t("Find a state", "राज्य खोजें")}
        none={none}
        onChange={(id) => {
          setState(id);
          setDistrict("");
        }}
      />
      <Picker
        label={t("District", "ज़िला")}
        value={district}
        choices={places.districts
          .filter(({ stateId }) => stateId === state)
          .map((item) => ({ value: item.id, text: said(item), also: `${item.nameEn} ${item.nameHi ?? ""}` }))}
        find={t("Find a district", "ज़िला खोजें")}
        none={none}
        onChange={(id) => {
          setDistrict(id);
          const url = new URL(location.href);
          url.searchParams.set("district", id);
          url.searchParams.delete("page");
          if (document.dispatchEvent(new CustomEvent("open-prices", { detail: url.href, cancelable: true })))
            location.assign(url);
        }}
      />
    </div>
  );
}
