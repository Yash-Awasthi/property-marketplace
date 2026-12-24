"use client";

import { Badge, toneOf } from "@/components/forms";
import ui from "@/components/ui.module.css";
import type { Language } from "@/lib/site";
import { checkName, pick, statusName } from "@/lib/text";
import type { OwnOffer } from "@/lib/types";
import { why } from "./why";

export function Checks({ lang, offer }: { lang: Language; offer: OwnOffer }) {
  const t = pick(lang);
  const todo = offer.checks.filter((check) => check.result !== "passed");
  return (
    <section className={ui.section}>
      <h2>{t("Checks", "जाँचें")}</h2>
      {todo.length === 0 && <p>{t("Every check has passed.", "सभी जाँचें सही रहीं।")}</p>}
      <ul className={ui.items}>
        {offer.checks
          .filter((check) => check.reason !== "not_needed")
          .sort((a, b) => Number(a.result === "passed") - Number(b.result === "passed"))
          .map((check) => (
            <li key={check.kind}>
              <div className={`${ui.row} ${ui.between}`}>
                <strong>{checkName(lang, check.kind)}</strong>
                <Badge tone={toneOf(check.result)}>
                  {check.result === "expired" ? statusName(lang, "ended") : statusName(lang, check.result)}
                </Badge>
              </div>
              {check.reason && check.result !== "passed" && <p>{why(lang, check.reason)}</p>}
            </li>
          ))}
      </ul>
    </section>
  );
}
