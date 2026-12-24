"use client";

import { useState } from "react";
import type { Spot } from "@/components/map";
import ui from "@/components/ui.module.css";
import { area } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";
import { PlaceMap } from "./offers";

export function MatchRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const [map, setMap] = useState(false);
  const sides = [row.property, row.candidate];
  return (
    <>
      <h2>
        {t("Likeness", "समानता")} {Math.round(row.score * 100)}%, {row.signals.metres} m
        {row.signals.overlaps && t(", the land overlaps", ", ज़मीन एक-दूसरे पर चढ़ी है")}
      </h2>
      <div className={ui.two}>
        {sides.map((side, index) => (
          <div key={side.id} className={ui.stack}>
            <h3>{index ? t("Already here", "पहले से") : t("New", "नई")}</h3>
            <Facts
              rows={[
                [t("Type", "प्रकार"), typeName(lang, side.type)],
                [t("Address", "पता"), side.typedAddress],
                [t("Area", "क्षेत्रफल"), area(side.areaSqft, lang)],
                [t("Numbers", "नंबर"), side.keys.map((key: string) => key.split("|").slice(2).join(" ")).join("; ")],
              ]}
            />
            <div className={ui.row}>
              {side.photos.filter(Boolean).map((photo: { url: string }) => (
                <img key={photo.url} src={photo.url} alt="" width={110} loading="lazy" />
              ))}
            </div>
          </div>
        ))}
      </div>
      {map ? (
        <PlaceMap
          lang={lang}
          label={t("Both places", "दोनों जगहें")}
          center={[row.property.longitude, row.property.latitude]}
          zoom={18}
          points={sides.map((side, index) => ({
            id: null,
            at: [side.longitude, side.latitude] as Spot,
            label: index ? t("Already here", "पहले से") : t("New", "नई"),
          }))}
          shape={row.property.boundaryGeojson?.coordinates[0]?.slice(0, -1)}
        />
      ) : (
        <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setMap(true)}>
          {t("Show both on the map", "दोनों को नक्शे पर दिखाएँ")}
        </button>
      )}
      <Decide
        lang={lang}
        path={`/staff/matches/${row.id}/decision`}
        done={done}
        choices={[
          { label: t("Same: ask a second person", "एक ही: दूसरे व्यक्ति से पूछें"), body: { same: true } },
          { label: t("Two different places", "दो अलग जगहें"), body: { same: false } },
        ]}
      />
    </>
  );
}
