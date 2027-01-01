"use client";

import { Fragment, type ReactNode, useState } from "react";
import type { Spot } from "@/components/map";
import ui from "@/components/ui.module.css";
import type { Language } from "@/lib/site";
import { propertyPart } from "@/lib/staff-text";
import { factName, factValue, pick } from "@/lib/text";
import { Decide } from "../decide";
import { Separate } from "../separate";
import { Facts, type Row } from "./complaints";
import { PlaceMap } from "./offers";
import { passFailChoices } from "./papers";

export function CorrectionRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const passFail = passFailChoices(t);
  const { apart, boundary, details, ...proposed } = row.proposed;
  const [shown, setShown] = useState<"now" | "new" | null>(null);
  const before: Spot[] = row.boundaryGeojson?.coordinates[0]?.slice(0, -1) ?? [];
  const none = t("not given", "नहीं दिया");
  const corners = (shape: Spot[]) => (shape.length ? t(`${shape.length} corners`, `${shape.length} कोने`) : none);
  const words = (value: unknown) =>
    value === undefined || value === null
      ? none
      : typeof value === "object"
        ? JSON.stringify(value)
        : factValue(lang, String(value as string | number | boolean));
  return (
    <>
      <h2>{row.typedAddress}</h2>
      <Facts
        rows={[
          [t("Reason", "कारण"), row.reason],
          [propertyPart(lang, "apart"), apart && t(`${apart.metres} m away`, `${apart.metres} मीटर दूर`)],
          ...Object.entries(proposed).map(([key, value]): [string, ReactNode] => [
            propertyPart(lang, key),
            <Fragment key={key}>
              {String(row[key] ?? none)} → {typeof value === "string" ? value : JSON.stringify(value)}
            </Fragment>,
          ]),
          ...Object.entries(details ?? {}).map(([key, value]): [string, ReactNode] => [
            factName(lang, key),
            <Fragment key={key}>
              {words(row.details?.[key])} → {words(value)}
            </Fragment>,
          ]),
          [
            propertyPart(lang, "boundary"),
            boundary && (
              <Fragment key="boundary">
                {corners(before)} → {corners(boundary)}
              </Fragment>
            ),
          ],
        ]}
      />
      {boundary && (
        <div className={ui.row}>
          {before.length > 0 && (
            <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setShown("now")}>
              {t("Show the boundary now", "अभी की सीमा दिखाएँ")}
            </button>
          )}
          <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setShown("new")}>
            {t("Show the proposed boundary", "प्रस्तावित सीमा दिखाएँ")}
          </button>
        </div>
      )}
      {shown && (
        <PlaceMap
          key={shown}
          lang={lang}
          label={shown === "now" ? t("Boundary now", "अभी की सीमा") : t("Proposed boundary", "प्रस्तावित सीमा")}
          center={[row.longitude, row.latitude]}
          zoom={18}
          points={[{ id: null, at: [row.longitude, row.latitude] as Spot, label: row.typedAddress }]}
          shape={shown === "now" ? before : boundary}
        />
      )}
      {/* Offered before the decision, which cannot move the pin. */}
      {apart && <Separate lang={lang} offerId={apart.offerId} done={done} />}
      <Decide lang={lang} path={`/staff/corrections/${row.id}/decision`} done={done} choices={passFail} />
    </>
  );
}
