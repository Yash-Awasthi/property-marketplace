"use client";

import { useState } from "react";
import { Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import { day } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";

type Counts = Record<"views" | "saves" | "contacts" | "visits", number>;
interface Results {
  weeks: (Counts & { from: string })[];
  total: Counts;
}

const COLUMNS: [keyof Counts, string, string][] = [
  ["views", "Views", "देखा"],
  ["saves", "Saves", "सहेजा"],
  ["contacts", "Contacts", "संपर्क"],
  ["visits", "Visits", "विज़िट"],
];

/** Twelve weeks of one offer, or of all together. Asked for only once it is opened. */
export function ResultsFold({ lang, path, label, about }: FoldProps) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => event.currentTarget.open && setOpen(true)}>
      <summary>
        {label}
        {about && <span className={ui.hidden}> {about}</span>}
      </summary>
      {open && <Table lang={lang} path={path} />}
    </details>
  );
}
interface FoldProps {
  lang: Language;
  path: string;
  label: string;
  about?: string;
}

function Table({ lang, path }: { lang: Language; path: string }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<Results>(path);
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  return (
    <div className={ui.fit}>
      <table className={ui.table} data-stack>
        <thead>
          <tr>
            <th scope="col">{t("Week from", "सप्ताह")}</th>
            {COLUMNS.map(([key, en, hi]) => (
              <th key={key} scope="col">
                {t(en, hi)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...data.weeks].reverse().map((week) => (
            <tr key={week.from}>
              <th scope="row">{day(week.from, lang)}</th>
              {COLUMNS.map(([key, en, hi]) => (
                <td key={key} data-label={t(en, hi)}>
                  {week[key]}
                </td>
              ))}
            </tr>
          ))}
          <tr>
            <th scope="row">{t("All 12 weeks", "सभी 12 सप्ताह")}</th>
            {COLUMNS.map(([key, en, hi]) => (
              <td key={key} data-label={t(en, hi)}>
                <strong>{data.total[key]}</strong>
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
