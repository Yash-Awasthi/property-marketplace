"use client";

import { useState } from "react";
import ui from "@/components/ui.module.css";
import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import { Decide } from "../decide";
import type { Row } from "./complaints";
import { passFailChoices } from "./papers";

export function LiveVideoRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const passFail = passFailChoices(t);
  const [extra, setExtra] = useState<Record<string, string>>({});
  const points: [string, string][] = [
    [
      "sellerFaceMatchesIdentity",
      t("The seller’s face matches the identity card", "विक्रेता का चेहरा पहचान पत्र से मिलता है"),
    ],
    ["placeMatchesPin", t("The place matches the pin", "जगह निशान से मेल खाती है")],
    ["boundaryShown", t("The whole boundary was shown", "पूरी सीमा दिखाई गई")],
    ["nobodyElseInPossession", t("Nobody else uses the land", "ज़मीन कोई और इस्तेमाल नहीं कर रहा")],
  ];
  const checklist = Object.fromEntries(points.map(([key]) => [key, extra[key] === "yes"]));
  return (
    <>
      <h2>
        {row.seller}, {row.scheduledAt && dayTime(row.scheduledAt, lang)}
      </h2>
      <p>{row.typedAddress}</p>
      {points.map(([key, label]) => (
        <label key={key} className={ui.tick}>
          <input
            type="checkbox"
            checked={extra[key] === "yes"}
            onChange={(event) => setExtra({ ...extra, [key]: event.target.checked ? "yes" : "" })}
          />
          <span>{label}</span>
        </label>
      ))}
      <Decide
        lang={lang}
        path={`/staff/live-video/${row.id}/complete`}
        done={done}
        choices={passFail.map((choice) => ({ ...choice, body: { ...choice.body, checklist } }))}
      />
    </>
  );
}
