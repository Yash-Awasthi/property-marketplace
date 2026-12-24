"use client";

import { useState } from "react";
import { Field, Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api, upload } from "@/lib/api";
import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import { Decide } from "../decide";
import type { Row } from "./complaints";

export function useInputs() {
  const [extra, setExtra] = useState<Record<string, string>>({});
  const input = (key: string, label: string, type = "text") => (
    <label className={ui.stack}>
      <span>{label}</span>
      <input
        className={ui.input}
        type={type}
        step="any"
        value={extra[key] ?? ""}
        onChange={(event) => setExtra({ ...extra, [key]: event.target.value })}
      />
    </label>
  );
  return { extra, setExtra, input };
}

/** Taken on the spot by staff, before the visit is finished. */
function VisitPhotos({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const [sent, setSent] = useState(0);
  const { busy, error, run } = useAction();
  return (
    <>
      <Field label={t("Photos you took there", "वहाँ आपकी ली हुई फ़ोटो")}>
        {(field) => (
          <input
            {...field}
            className={ui.input}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            multiple
            disabled={busy}
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = "";
              run(async () => {
                for (const file of files) {
                  const made = await api<{ id: string }>(`/staff/site-visits/${id}/photos`, {
                    method: "POST",
                    body: { bytes: file.size },
                  });
                  await upload("media", made.id, file, () => {});
                  setSent((count) => count + 1);
                }
              });
            }}
          />
        )}
      </Field>
      <p role="status">{sent > 0 && t(`${sent} photos sent`, `${sent} फ़ोटो भेजी गईं`)}</p>
      <Problem error={error} lang={lang} />
    </>
  );
}

export function VisitRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const { extra, setExtra, input } = useInputs();
  return (
    <>
      <h2>{row.typedAddress}</h2>
      <p>
        {row.scheduledAt && dayTime(row.scheduledAt, lang)} ({row.latitude.toFixed(5)}, {row.longitude.toFixed(5)})
      </p>
      <button
        type="button"
        className={`${ui.button} ${ui.quiet}`}
        onClick={() =>
          navigator.geolocation?.getCurrentPosition(({ coords }) =>
            setExtra({ ...extra, latitude: String(coords.latitude), longitude: String(coords.longitude) }),
          )
        }
      >
        {t("I am here: use my position", "मैं यहीं हूँ: मेरी जगह लें")}
      </button>
      <div className={ui.two}>
        {input("latitude", t("Latitude", "अक्षांश"), "number")}
        {input("longitude", t("Longitude", "देशांतर"), "number")}
      </div>
      <VisitPhotos lang={lang} id={row.id} />
      <Decide
        lang={lang}
        path={`/staff/site-visits/${row.id}/complete`}
        done={done}
        reasonKey="findings"
        reasonLabel={t("What you saw", "आपने क्या देखा")}
        choices={[
          {
            label: t("Finish the visit", "विज़िट पूरी करें"),
            body: { latitude: Number(extra.latitude), longitude: Number(extra.longitude) },
          },
        ]}
      />
    </>
  );
}
