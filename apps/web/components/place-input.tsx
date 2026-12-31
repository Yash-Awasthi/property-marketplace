"use client";

import { useEffect, useId, useRef, useState } from "react";
import { api } from "@/lib/api";
import { placeName } from "@/lib/paths";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { Locality } from "@/lib/types";
import ui from "./ui.module.css";

/** Suggests known places in Hindi and English, whatever the spelling. */
export function PlaceInput({
  lang,
  value,
  onChange,
  onClear,
  listing,
  optional,
}: {
  lang: Language;
  value: Locality | null;
  onChange: (place: Locality) => void;
  /** Called when new typing makes the chosen place no longer the one in the field. */
  onClear?: () => void;
  /** Offers only the places a property can lie in, not a whole city or district. */
  listing?: boolean;
  /** For a form that collects several places and may already have one. */
  optional?: boolean;
}) {
  const t = pick(lang);
  const id = useId();
  const nameOf = (place: Locality) => placeName(lang, place);
  const [text, setText] = useState("");
  const [items, setItems] = useState<Locality[] | null>(null);
  const [active, setActive] = useState(-1);
  const chosen = value ? nameOf(value) : "";
  const input = useRef<HTMLInputElement>(null);
  const cleared = useRef(false);
  useEffect(() => {
    // A choice cleared by typing must not wipe what is being typed.
    if (cleared.current && !chosen) cleared.current = false;
    else setText(chosen);
  }, [chosen]);

  // A form cannot be sent with words that are not a chosen place.
  const unpicked = text && text !== chosen ? t("Choose a place from the list", "सूची से जगह चुनें") : "";
  useEffect(() => input.current?.setCustomValidity(unpicked), [unpicked]);

  useEffect(() => {
    const query = text.trim();
    if (!query || query === chosen) {
      setItems(null);
      return;
    }
    const stop = new AbortController();
    const timer = setTimeout(() => {
      api<{ items: Locality[] }>(
        `/localities?q=${encodeURIComponent(query.slice(0, 80))}${listing ? "&listing=1" : ""}`,
        {
          signal: stop.signal,
        },
      ).then(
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
  }, [text, chosen, listing]);

  const take = (place: Locality) => {
    cleared.current = false;
    onChange(place);
    setText(nameOf(place));
    setItems(null);
  };

  return (
    <div className={ui.field}>
      <label htmlFor={id}>
        {listing ? t("City, locality or village", "शहर, इलाका या गाँव") : t("Locality or village", "इलाका या गाँव")}
      </label>
      <input
        ref={input}
        id={id}
        className={ui.input}
        required={!optional}
        role="combobox"
        aria-expanded={Boolean(items?.length)}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          if (value && onClear && event.target.value !== chosen) {
            cleared.current = true;
            onClear();
          }
        }}
        onKeyDown={(event) => {
          // While a Hindi keyboard is composing a word, the keys belong to it.
          if (!items?.length || event.nativeEvent.isComposing) return;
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
