"use client";

import { Badge, toneOf } from "@/components/forms";
import ui from "@/components/ui.module.css";
import type { Language } from "@/lib/site";
import { checkName, pick, statusName } from "@/lib/text";
import type { OwnOffer } from "@/lib/types";
import { why } from "./why";

export function Checks({ lang, offer }: { lang: Language; offer: OwnOffer }) {
  const t = pick(lang);
  const hours = (count: number) =>
    count > 48
      ? t(`${Math.ceil(count / 24)} days`, `${Math.ceil(count / 24)} दिन`)
      : t(`${count} ${count === 1 ? "hour" : "hours"}`, `${count} घंटे`);
  const todo = offer.checks.filter((check) => check.result !== "passed");
  return (
    <section className={ui.section}>
      <h2>{t("Checks", "जाँचें")}</h2>
      {todo.length === 0 && <p>{t("Every check has passed.", "सभी जाँचें सही रहीं।")}</p>}
      <ul className={ui.items}>
        {offer.checks
          .filter((check) => check.reason !== "not_needed" && check.reason !== "switched_off")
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
              {check.kind === "approval" && check.result !== "passed" && Boolean(offer.approvalHours) && (
                <p className={ui.help}>
                  {t(
                    `In the last four weeks 8 of 10 were approved within ${hours(offer.approvalHours!)}.`,
                    `पिछले चार हफ़्तों में 10 में से 8 को ${hours(offer.approvalHours!)} में मंज़ूरी मिली।`,
                  )}
                </p>
              )}
            </li>
          ))}
      </ul>
    </section>
  );
}
