"use client";

import { useEffect, useId, useState } from "react";
import { api } from "@/lib/api";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { Locality } from "@/lib/types";
import ui from "./ui.module.css";

/** Suggests known places in Hindi and English, whatever the spelling. */
export function PlaceInput({
  lang,
  value,
  onChange,
}: {
  lang: Language;
  value: Locality | null;
  onChange: (place: Locality) => void;
}) {
  const t = pick(lang);
  const id = useId();
  const nameOf = (place: Locality) => `${(lang === "hi" && place.nameHi) || place.nameEn}, ${place.district}`;
  const [text, setText] = useState("");
  const [items, setItems] = useState<Locality[] | null>(null);
  const [active, setActive] = useState(-1);
  const chosen = value ? nameOf(value) : "";
  useEffect(() => setText(chosen), [chosen]);

  useEffect(() => {
    const query = text.trim();
    if (!query || query === chosen) {
      setItems(null);
      return;
    }
    const stop = new AbortController();
    const timer = setTimeout(() => {
      api<{ items: Locality[] }>(`/localities?q=${encodeURIComponent(query.slice(0, 80))}`, {
        signal: stop.signal,
      }).then(
        (reply) => {
          setItems(reply.items);
          setActive(-1);
        },
        () => {},
      );
    }, 180);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [text, chosen]);

  const take = (place: Locality) => {
    onChange(place);
    setText(nameOf(place));
    setItems(null);
  };

  return (
    <div className={ui.field}>
      <label htmlFor={id}>{t("Locality or village", "मोहल्ला या गाँव")}</label>
      <input
        id={id}
        className={ui.input}
        required
        role="combobox"
        aria-expanded={Boolean(items?.length)}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (!items?.length) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setActive((active + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
          } else if (event.key === "Enter") {
            event.preventDefault();
            take(items[Math.max(0, active)]!);
          } else if (event.key === "Escape") setItems(null);
        }}
      />
      <div id={`${id}-list`} role="listbox" aria-label={t("Places", "जगहें")} className={ui.suggestions}>
        {items?.map((place, index) => (
          <button
            key={place.id}
            id={`${id}-${index}`}
            type="button"
            role="option"
            aria-selected={index === active}
            tabIndex={-1}
            onClick={() => take(place)}
          >
            {nameOf(place)}
          </button>
        ))}
      </div>
      {items?.length === 0 && (
        <p className={ui.help} role="status">
          {t(
            "We do not know this place yet. Try the nearest larger one.",
            "यह जगह अभी हमारी सूची में नहीं है। पास की बड़ी जगह लिखें।",
          )}
        </p>
      )}
    </div>
  );
}
