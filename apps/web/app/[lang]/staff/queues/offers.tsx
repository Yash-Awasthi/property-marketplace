"use client";

import { useState } from "react";
import { MapGround } from "@/components/bones";
import ui from "@/components/ui.module.css";
import dynamic from "@/lib/dynamic";
import { day, distance, sizeOf } from "@/lib/format";
import type { Language } from "@/lib/site";
import { answerName, checkName, ownershipName, pick, reasonText, typeName } from "@/lib/text";
import type { Ownership } from "@/lib/types";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";
import { passFailChoices } from "./papers";

export const PlaceMap = dynamic(() => import("@/components/map").then((module) => module.PlaceMap), {
  ssr: false,
  meanwhile: <MapGround />,
});

/** The four answers of the seller. */
export const ownershipLines = (lang: Language, said: Partial<Ownership> | null | undefined) =>
  Object.entries(said ?? {}).map(([key, value]) => `${ownershipName(lang, key)}: ${answerName(lang, value)}`);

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
          [
            t("Property", "संपत्ति"),
            [typeName(lang, row.type), sizeOf({ type: row.type, areaSqft: row.areaSqft }, lang)],
          ],
          [t("Address", "पता"), row.typedAddress],
          [t("Seller", "विक्रेता"), row.seller],
          [t("Description", "विवरण"), row.description],
          [t("Tribal ownership", "आदिवासी मालिकाना"), row.tribalLand],
          [t("The seller says", "विक्रेता का कहना"), ownershipLines(lang, row.ownership)],
          [t("Khasra", "खसरा"), row.details?.identity?.khasra],
          [t("RERA number", "रेरा नंबर"), row.details?.identity?.reraNumber ?? row.details?.noReraReason],
        ]}
      />
      {row.hint && (
        <p className={ui.note}>
          {row.hint.metres === null
            ? t("The map supplier does not find the typed address.", "नक्शे की सेवा को लिखा हुआ पता नहीं मिलता।")
            : t(
                `The map supplier places the typed address ${distance(row.hint.metres, lang)} from the pin.`,
                `नक्शे की सेवा के अनुसार लिखा पता निशान से ${distance(row.hint.metres, lang)} दूर है।`,
              )}{" "}
          {t("Asked on", "पूछने की तारीख")} {day(row.hint.askedAt, lang)}. {t("Only a hint.", "यह सिर्फ़ संकेत है।")}
        </p>
      )}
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
        choices={passFail.map((choice) => ({ ...choice, body: { ...choice.body, check: row.kind, mark: row.mark } }))}
      />
    </>
  );
}
