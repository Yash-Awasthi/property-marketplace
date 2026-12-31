"use client";

import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Icon } from "./icon";
import styles from "./picker.module.css";

export interface Choice {
  value: string;
  text: string;
  /** Other words it is found by, such as its name in the other language. */
  also?: string;
}

/** From this many choices on, typing is faster than looking. */
const LONG = 9;

/** One choice from a list in our own look, with a field to find it by name when the list is long. */
export function Picker({
  label,
  value,
  choices,
  find,
  none,
  again,
  onChange,
}: {
  label: string;
  value: string;
  choices: Choice[];
  /** The words in the empty field. */
  find: string;
  /** What is said when nothing matches. */
  none: string;
  /** Whether the item that is chosen already counts as a choice too. */
  again?: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const whole = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState("");
  const [at, setAt] = useState(0);
  const chosen = choices.find((choice) => choice.value === value);
  const sought = words.trim().toLowerCase();
  const shown = sought
    ? choices.filter(({ text, also }) => `${text} ${also ?? ""}`.toLowerCase().includes(sought))
    : choices;
  const long = choices.length >= LONG;

  const start = () => {
    setWords("");
    setAt(Math.max(0, choices.indexOf(chosen!)));
    setOpen(true);
  };
  const close = (back: boolean) => {
    setOpen(false);
    if (back) opener.current?.focus();
  };
  const choose = (choice: Choice | undefined) => {
    if (!choice) return;
    close(true);
    if (again || choice.value !== value) onChange(choice.value);
  };

  useEffect(() => {
    if (!open) return;
    // On a touch screen the field would bring up the keyboard before the list is read.
    const first = matchMedia("(hover: hover)").matches ? field.current : null;
    (first ?? list.current)?.focus({ preventScroll: true });
    const outside = (event: Event) => {
      if (!whole.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  useEffect(() => {
    if (!open || !list.current) return;
    // Only the list may scroll, not the page.
    const item = list.current.children[at] as HTMLElement | undefined;
    if (!item) return;
    const { scrollTop, clientHeight } = list.current;
    if (item.offsetTop < scrollTop) list.current.scrollTop = item.offsetTop - 6;
    else if (item.offsetTop + item.offsetHeight > scrollTop + clientHeight)
      list.current.scrollTop = item.offsetTop + item.offsetHeight - clientHeight + 6;
  }, [open, at]);

  const keys = (event: KeyboardEvent) => {
    const last = shown.length - 1;
    const to: Record<string, number> = {
      ArrowDown: at >= last ? 0 : at + 1,
      ArrowUp: at <= 0 ? last : at - 1,
      PageDown: Math.min(last, at + 7),
      PageUp: Math.max(0, at - 7),
      ...(event.target === list.current && { Home: 0, End: last }),
    };
    if (event.key in to) setAt(Math.max(0, to[event.key]!));
    else if (event.key === "Enter" || (event.key === " " && event.target === list.current)) choose(shown[at]);
    else if (event.key === "Escape") close(true);
    else return;
    event.preventDefault();
    // What holds the map must not close with the list.
    event.stopPropagation();
  };
  const active = shown[at] ? `${id}-${at}` : undefined;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only hears that the focus went elsewhere
    <div
      ref={whole}
      className={styles.picker}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={opener}
        type="button"
        className={styles.opener}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={chosen ? `${label}: ${chosen.text}` : label}
        data-set={chosen ? "" : undefined}
        disabled={!choices.length}
        onClick={() => (open ? close(true) : start())}
        onKeyDown={(event) => {
          if (open || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
          event.preventDefault();
          start();
        }}
      >
        <span>{chosen?.text ?? label}</span>
      </button>
      {open && (
        <div className={styles.panel}>
          {long && (
            <div className={styles.find}>
              <Icon name="magnifying-glass" size={18} />
              <input
                ref={field}
                role="combobox"
                aria-expanded="true"
                aria-controls={id}
                aria-activedescendant={active}
                aria-autocomplete="list"
                aria-label={find}
                placeholder={find}
                autoComplete="off"
                spellCheck={false}
                value={words}
                onKeyDown={keys}
                onChange={(event) => {
                  setWords(event.currentTarget.value);
                  setAt(0);
                }}
              />
            </div>
          )}
          <div
            ref={list}
            id={id}
            className={styles.list}
            role="listbox"
            aria-label={label}
            aria-activedescendant={active}
            tabIndex={-1}
            onKeyDown={keys}
            onClick={(event) => {
              const item = (event.target as Element).closest("[role=option]");
              if (item) choose(shown[[...event.currentTarget.children].indexOf(item)]);
            }}
          >
            {shown.map((choice, index) => (
              <div
                key={choice.value}
                id={`${id}-${index}`}
                role="option"
                tabIndex={-1}
                aria-selected={choice === chosen}
                data-at={index === at ? "" : undefined}
                onPointerMove={() => index !== at && setAt(index)}
              >
                <span>{choice.text}</span>
                {choice === chosen && <Icon name="check" size={18} />}
              </div>
            ))}
          </div>
          <p role="status" hidden={shown.length > 0}>
            {shown.length ? "" : none}
          </p>
        </div>
      )}
    </div>
  );
}
