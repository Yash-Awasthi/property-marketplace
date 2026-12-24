"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import ui from "@/components/ui.module.css";
import { area } from "@/lib/format";
import type { Language } from "@/lib/site";
import { checkName, pick, reasonText, typeName } from "@/lib/text";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";
import { passFailChoices } from "./papers";

export const PlaceMap = dynamic(() => import("@/components/map").then((module) => module.PlaceMap), { ssr: false });

export function OfferRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const passFail = passFailChoices(t);
  const [map, setMap] = useState(false);
  return (
    <>
      <h2>
        {checkName(lang, row.kind)}: {reasonText(lang, row.reason ?? "")}
      </h2>
      <Facts
        rows={[
          [t("Property", "संपत्ति"), `${typeName(lang, row.type)}, ${area(row.areaSqft, lang)}`],
          [t("Address", "पता"), row.typedAddress],
          [t("Seller", "विक्रेता"), row.seller],
          [t("Description", "विवरण"), row.description],
          [t("Tribal ownership", "आदिवासी मालिकाना"), row.tribalLand],
          [t("Khasra", "खसरा"), row.details?.identity?.khasra],
          [t("RERA number", "रेरा नंबर"), row.details?.identity?.reraNumber ?? row.details?.noReraReason],
        ]}
      />
      {map ? (
        <PlaceMap
          lang={lang}
          label={row.typedAddress}
          center={[row.longitude, row.latitude]}
          zoom={16}
          points={[{ id: null, at: [row.longitude, row.latitude], label: t("Pin", "निशान") }]}
        />
      ) : (
        <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setMap(true)}>
          {t("Show the map", "नक्शा दिखाएँ")}
        </button>
      )}
      <Decide
        lang={lang}
        path={`/staff/offers/${row.offerId}/decision`}
        done={done}
        choices={[
          ...passFail.map((choice) => ({ ...choice, body: { ...choice.body, check: row.kind } })),
          { label: t("Remove the offer", "प्रस्ताव हटाएँ"), body: { action: "remove" }, danger: true },
        ]}
      />
    </>
  );
}
