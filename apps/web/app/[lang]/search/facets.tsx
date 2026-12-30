"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import ui from "@/components/ui.module.css";
import { api } from "@/lib/api";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import styles from "./search.module.css";

type Counts = Record<string, Record<string, number>>;

const FIELDS = ["seller", "minArea", "maxArea"];

/** The further filters. How many each choice would leave is asked only when somebody opens them. */
export function Facets({
  lang,
  groups,
  chosen,
  query,
  open,
  children,
}: {
  lang: Language;
  groups: { name: string; label: string; many: boolean; choices: [value: string, name: string][] }[];
  chosen: Record<string, string>;
  query: Record<string, string>;
  open: boolean;
  children: React.ReactNode;
}) {
  const t = pick(lang);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [most, setMost] = useState(0);
  const [set, setSet] = useState(() =>
    [...FIELDS, ...groups.map(({ name }) => name)].reduce(
      (sum, name) => sum + (chosen[name] ? chosen[name].split(",").length : 0),
      0,
    ),
  );
  const asked = useRef(false);
  const ask = () => {
    if (asked.current) return;
    asked.current = true;
    api<{ counts: Counts; most: number }>(`/search/facets?${new URLSearchParams(query)}`).then(
      (reply) => {
        setMost(reply.most);
        setCounts(reply.counts);
      },
      // Without the numbers the filters still work.
      () => {},
    );
  };
  const panel = useRef<HTMLDetailsElement>(null);
  // Open from the start, or opened before this part ran.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only once, when it starts
  useEffect(() => {
    if (panel.current?.open) ask();
  }, []);
  const number = (count: number) => (count > most ? `${most.toLocaleString("en-IN")}+` : count.toLocaleString("en-IN"));

  const inputs = () => [...panel.current!.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select")];
  const isSet = (field: HTMLInputElement | HTMLSelectElement) =>
    field instanceof HTMLInputElement && field.type === "checkbox" ? field.checked : field.value !== "";
  const changed = (event: FormEvent) => {
    const box = event.target as HTMLInputElement;
    // Of "2 or more" and "3 or more" only one can be meant, and none of them means any.
    if (box.type === "checkbox" && box.checked && box.dataset.one !== undefined) {
      for (const other of inputs())
        if (other !== box && other.name === box.name) (other as HTMLInputElement).checked = false;
    }
    setSet(inputs().filter(isSet).length);
  };
  const clear = () => {
    for (const field of inputs()) {
      if (field instanceof HTMLInputElement && field.type === "checkbox") field.checked = false;
      else field.value = "";
    }
    setSet(0);
    panel.current!.dispatchEvent(new Event("input", { bubbles: true }));
  };

  return (
    <details
      ref={panel}
      className={styles.more}
      open={open}
      // Somebody may open it before this part has started.
      suppressHydrationWarning
      onToggle={(event) => event.currentTarget.open && ask()}
      onInputCapture={changed}
    >
      <summary>
        {t("More filters", "और फ़िल्टर")}
        {set > 0 && (
          <span className={styles.set}>
            {set}
            <span className={ui.hidden}> {t("chosen", "चुने हुए")}</span>
          </span>
        )}
      </summary>
      <div className={styles.panel}>
        <div className={styles.fields}>{children}</div>
        <div className={styles.facets}>
          {groups
            // A filter that is switched off gets no numbers.
            .filter(({ name }) => !counts || counts[name])
            .map(({ name, label, many, choices }) => {
              const now = chosen[name]?.split(",") ?? [];
              return (
                <fieldset key={name}>
                  <legend>{label}</legend>
                  {choices.map(([value, text]) => {
                    const count = counts?.[name]?.[value];
                    return (
                      <label key={value} data-none={count === 0 ? "" : undefined}>
                        <input
                          type="checkbox"
                          name={name}
                          value={value}
                          defaultChecked={now.includes(value)}
                          data-one={many ? undefined : ""}
                        />
                        <span>{text}</span>
                        {count !== undefined && (
                          <small>
                            <span aria-hidden="true">{number(count)}</span>
                            <span className={ui.hidden}>{t(`${number(count)} results`, `${number(count)} नतीजे`)}</span>
                          </small>
                        )}
                      </label>
                    );
                  })}
                </fieldset>
              );
            })}
        </div>
        <div className={styles.act}>
          <button type="button" className={styles.clear} disabled={!set} onClick={clear}>
            <Icon name="x" size={18} />
            {t("Clear these filters", "ये फ़िल्टर हटाएँ")}
          </button>
          <button type="submit" className={ui.button} data-live-count="">
            {t("Show properties", "संपत्तियाँ दिखाएँ")}
          </button>
        </div>
      </div>
    </details>
  );
}
