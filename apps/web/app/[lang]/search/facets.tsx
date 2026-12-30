"use client";

import { useEffect, useRef, useState } from "react";
import ui from "@/components/ui.module.css";
import { api } from "@/lib/api";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import styles from "./search.module.css";

type Counts = Record<string, Record<string, number>>;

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
  return (
    <details ref={panel} className={styles.more} open={open} onToggle={(event) => event.currentTarget.open && ask()}>
      <summary>{t("More filters", "और फ़िल्टर")}</summary>
      <div>{children}</div>
      <div className={styles.facets}>
        {groups
          // A filter that is switched off gets no numbers.
          .filter(({ name }) => !counts || counts[name])
          .map(({ name, label, many, choices }) => {
            const now = chosen[name]?.split(",") ?? [];
            return (
              <fieldset key={name}>
                <legend>{label}</legend>
                {choices.map(([value, text]) => (
                  <label key={value} className={ui.choice}>
                    <input
                      type={many || choices.length === 1 ? "checkbox" : "radio"}
                      name={name}
                      value={value}
                      defaultChecked={now.includes(value)}
                    />
                    <span className={counts?.[name]?.[value] === 0 ? styles.none : undefined}>
                      {text}
                      {counts?.[name]?.[value] !== undefined && (
                        <>
                          {" "}
                          <span className={styles.number}>
                            <span aria-hidden="true">{number(counts[name][value])}</span>
                            <span className={ui.hidden}>
                              {t(`${number(counts[name][value])} results`, `${number(counts[name][value])} नतीजे`)}
                            </span>
                          </span>
                        </>
                      )}
                    </span>
                  </label>
                ))}
                {!many && choices.length > 1 && (
                  <label className={ui.choice}>
                    <input type="radio" name={name} value="" defaultChecked={!now.length} />
                    <span>{t("Any", "कोई भी")}</span>
                  </label>
                )}
              </fieldset>
            );
          })}
      </div>
    </details>
  );
}
