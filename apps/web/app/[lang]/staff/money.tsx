"use client";

import { Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import { day, money } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, statusName } from "@/lib/text";
import { Decide } from "./decide";

interface Data {
  refunds: {
    id: string;
    status: string;
    amountPaise: number;
    reason: string;
    lastError: string | null;
    tries: number;
    dueAt: string;
    accountId: string;
  }[];
  differences: {
    id: string;
    day: string;
    reference: string;
    kind: "missing_here" | "missing_there" | "other_amount" | "other_state";
    oursPaise: number | null;
    theirsPaise: number | null;
  }[];
}

/** Money that did not go its way by itself: refunds the company refused, and what the daily comparison found. */
export function Money({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<Data>("/staff/money");
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const kinds = {
    missing_here: t("The company has it, we do not", "कंपनी के पास है, हमारे पास नहीं"),
    missing_there: t("We have it, the company does not", "हमारे पास है, कंपनी के पास नहीं"),
    other_amount: t("The sums differ", "रकम अलग है"),
    other_state: t("The company says something else about it", "कंपनी इसकी स्थिति अलग बताती है"),
  };
  const sum = (paise: number | null) => (paise === null ? "–" : money(paise, lang, true));
  return (
    <>
      <h3>{t("Refunds that are stuck or late", "रुके या देर वाले रिफ़ंड")}</h3>
      {data.refunds.length === 0 && <p>{t("None.", "कोई नहीं।")}</p>}
      <ul className={ui.items}>
        {data.refunds.map((refund) => (
          <li key={refund.id}>
            <strong>{money(refund.amountPaise, lang, true)}</strong>, {statusName(lang, refund.status)},{" "}
            {t("due", "देना है")} {day(refund.dueAt, lang)}
            <p>{refund.reason}</p>
            {refund.lastError && (
              <p className={ui.help}>
                {t("The company said", "कंपनी ने कहा")}: {refund.lastError} ({refund.tries})
              </p>
            )}
            <p className={ui.help}>
              {t("Account", "खाता")} {refund.accountId}
            </p>
            {refund.status === "failed" && (
              <Decide
                lang={lang}
                path={`/staff/refunds/${refund.id}/again`}
                done={reload}
                choices={[{ label: t("Send it again", "फिर भेजें"), body: {} }]}
              />
            )}
          </li>
        ))}
      </ul>
      <h3>{t("Differences to explain", "समझाने वाले अंतर")}</h3>
      {data.differences.length === 0 && <p>{t("None.", "कोई नहीं।")}</p>}
      <ul className={ui.items}>
        {data.differences.map((one) => (
          <li key={one.id}>
            <strong>{kinds[one.kind]}</strong>
            <p>
              {day(one.day, lang)}, {one.reference}. {t("Ours", "हमारा")} {sum(one.oursPaise)}, {t("theirs", "उनका")}{" "}
              {sum(one.theirsPaise)}
            </p>
            <Decide
              lang={lang}
              path={`/staff/payment-differences/${one.id}/explain`}
              done={reload}
              choices={[{ label: t("Explained", "समझा दिया"), body: {} }]}
            />
          </li>
        ))}
      </ul>
    </>
  );
}
