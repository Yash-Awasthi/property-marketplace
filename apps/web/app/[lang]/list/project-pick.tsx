"use client";

import { useEffect } from "react";
import { Field } from "@/components/forms";
import type { Spot } from "@/components/map";
import { useLoad } from "@/components/use";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";

/** Offers the projects near the pin, by name. Shows nothing when there is none. */
export function ProjectPick({
  lang,
  at,
  value,
  fault,
  onPick,
}: {
  lang: Language;
  at: Spot;
  value: string;
  fault?: string;
  onPick: (id: string, name?: string) => void;
}) {
  const t = pick(lang);
  const { data } = useLoad<{ items: { id: string; name: string }[] }>(
    `/projects/near?latitude=${at[1]}&longitude=${at[0]}`,
  );
  // One chosen for another pin is not sent.
  useEffect(() => {
    if (value && data && !data.items.some((item) => item.id === value)) onPick("");
  }, [value, data, onPick]);
  if (!data?.items.length) return null;
  return (
    <Field
      label={t("Is it in one of these projects?", "क्या यह इनमें से किसी प्रोजेक्ट में है?")}
      help={t("Buyers then find it on the page of the project.", "तब खरीदार इसे प्रोजेक्ट के पेज पर पाते हैं।")}
      fault={fault}
    >
      {(field) => (
        <select
          {...field}
          value={value}
          onChange={(event) =>
            onPick(event.target.value, data.items.find((item) => item.id === event.target.value)?.name)
          }
        >
          <option value="">{t("No, or not sure", "नहीं, या पता नहीं")}</option>
          {data.items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}
