"use client";

import { useEffect, useId, useState } from "react";
import { Field } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { api } from "@/lib/api";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { Locality } from "@/lib/types";

/** Free text with what others in this city typed. Nobody has a list of all colonies, so any name is taken. */
export function AreaInput({
  lang,
  place,
  value,
  fault,
  onChange,
}: {
  lang: Language;
  place: Locality;
  value: string;
  fault?: string | undefined;
  onChange: (name: string) => void;
}) {
  const t = pick(lang);
  const id = useId();
  const [names, setNames] = useState<string[]>([]);
  const query = value.trim();
  useEffect(() => {
    if (query.length < 2) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      api<{ items: string[] }>(`/localities/${place.id}/areas?q=${encodeURIComponent(query)}`, {
        signal: stop.signal,
      }).then(
        ({ items }) => setNames(items.filter((name) => name !== query)),
        () => {},
      );
    }, 180);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [place.id, query]);
  return (
    <Field
      label={t("Colony, society or sector", "कॉलोनी, सोसाइटी या सेक्टर")}
      fault={fault}
      help={t("As people there call it. Leave it empty if there is none.", "जैसा वहाँ के लोग कहते हैं। न हो तो खाली छोड़ें।")}
    >
      {(field) => (
        <>
          <input
            {...field}
            className={ui.input}
            list={id}
            maxLength={80}
            autoComplete="off"
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
          <datalist id={id}>
            {names.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </datalist>
        </>
      )}
    </Field>
  );
}
