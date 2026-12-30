"use client";

import type { ComponentProps } from "react";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";

interface Props extends Omit<ComponentProps<"input">, "value"> {
  lang: Language;
  type: "date" | "datetime-local";
  value: string;
}

/** A date, or a date and a time, said in our words. src/own opens the calendar for it. */
export function When({ lang, value, ...rest }: Props) {
  const t = pick(lang);
  const timed = rest.type === "datetime-local";
  const time = Date.parse(timed ? `${value}Z` : `${value}T00:00Z`);
  const said = Number.isNaN(time)
    ? timed
      ? t("Choose day and time", "दिन और समय चुनें")
      : t("Choose a date", "तारीख चुनें")
    : new Intl.DateTimeFormat(lang === "hi" ? "hi-IN" : "en-IN", {
        timeZone: "UTC",
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
        ...(timed && { hour: "numeric", minute: "2-digit", hour12: true }),
      }).format(time);
  return (
    <div className="when" data-set={value ? "" : undefined}>
      <input {...rest} value={value} />
      <span aria-hidden="true">{said}</span>
    </div>
  );
}
