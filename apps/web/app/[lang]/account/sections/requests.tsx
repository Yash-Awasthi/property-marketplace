"use client";

import { useState } from "react";
import { Badge, Problem, toneOf, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day, priceRange } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import type { SaleReport } from "@/lib/types";
import type { SectionProps } from "../section";
import { useShown } from "./more";
import { OwnerTitle } from "./offer/owner-title";

interface Request {
  id: string;
  result: string;
  grantedBy: string | null;
  revokedAt: string | null;
  /** The owner's own no, not that of a check. */
  refused: boolean;
  createdAt: string;
  offerId: string;
  propertyId: string;
  intent: string;
  pricePaise: number | null;
  typedAddress: string;
  broker: string;
  /** Without an answer, or without the owner's own paper, the request ends then. */
  endsAt: string | null;
  title: { result: string; note: string | null } | null;
}

type Question = Pick<SaleReport, "id" | "reason" | "answerBy"> & {
  sellerName: string;
  type: string;
  nameEn: string;
  nameHi: string | null;
};

export function Requests({ lang }: SectionProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Request[] }>("/me/consent-requests");
  const { shown, more } = useShown(lang, data?.items);
  const { busy, error: fault, run } = useAction();
  const answer = (id: string, allow: boolean) =>
    run(async () => {
      await api(`/me/consent-requests/${id}`, { method: "POST", body: { allow } });
      reload();
    });
  const withdraw = (item: Request) =>
    run(async () => {
      await api(`/properties/${item.propertyId}/broker-consents/${item.offerId}`, { method: "DELETE" });
      reload();
    });
  return (
    <>
      <h1>{t("Broker requests", "ब्रोकर के अनुरोध")}</h1>
      <p className={ui.lead}>
        {t(
          "Brokers who want to list your property ask here. Say yes only if you know them. You can change your mind at any time.",
          "जो ब्रोकर आपकी संपत्ति डालना चाहते हैं, वे यहाँ पूछते हैं। तभी हाँ कहें जब आप उन्हें जानते हों। आप कभी भी मन बदल सकते हैं।",
        )}
      </p>
      <SaleQuestions lang={lang} />
      <div className={ui.section}>
        <Problem error={fault} lang={lang} />
        {!data && <Waiting error={error} lang={lang} retry={reload} />}
        {data?.items.length === 0 && <p>{t("No requests.", "कोई अनुरोध नहीं।")}</p>}
        <ul className={ui.items}>
          {shown.map((item) => {
            const open = item.result === "pending" && !item.grantedBy;
            const given = item.grantedBy && !item.revokedAt && item.result !== "failed";
            return (
              <li key={item.id}>
                <div className={`${ui.row} ${ui.between}`}>
                  <strong>{item.broker}</strong>
                  <Badge tone={open ? "wait" : given ? "good" : toneOf("failed")}>
                    {open
                      ? t("Waiting for you", "आपका इंतज़ार")
                      : given
                        ? t("You said yes", "आपने हाँ कहा")
                        : item.revokedAt
                          ? t("You withdrew", "आपने वापस लिया")
                          : item.refused
                            ? t("You said no", "आपने मना किया")
                            : t("Closed", "बंद")}
                  </Badge>
                </div>
                <p>
                  {item.typedAddress}
                  {item.pricePaise && `, ${priceRange(item.pricePaise, item.pricePaise, lang, item.intent === "rent")}`}
                </p>
                <p className={ui.help}>
                  {day(item.createdAt, lang)}
                  {open &&
                    item.endsAt &&
                    t(`. Answer by ${day(item.endsAt, lang)}`, `। ${day(item.endsAt, lang)} तक जवाब दें`)}
                </p>
                {given && <OwnerTitle lang={lang} request={item} reload={reload} />}
                <div className={ui.row}>
                  {open && (
                    <>
                      <button type="button" className={ui.button} disabled={busy} onClick={() => answer(item.id, true)}>
                        {t("Yes, they may list it", "हाँ, वे डाल सकते हैं")}
                      </button>
                      <button
                        type="button"
                        className={`${ui.button} ${ui.danger}`}
                        disabled={busy}
                        onClick={() => answer(item.id, false)}
                      >
                        {t("No", "नहीं")}
                      </button>
                    </>
                  )}
                  {given && (
                    <button
                      type="button"
                      className={`${ui.button} ${ui.danger}`}
                      disabled={busy}
                      onClick={() => withdraw(item)}
                    >
                      {t("Withdraw my consent", "मेरी सहमति वापस लें")}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {more}
      </div>
    </>
  );
}

/** A broker says the property is sold or let; the owner who agreed to the broker answers. */
function SaleQuestions({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Question[] }>("/me/sale-reports");
  const { shown, more } = useShown(lang, data?.items);
  const [answered, setAnswered] = useState<"yes" | "no" | "waits">();
  const { busy, error: fault, run } = useAction();
  const answer = (id: string, value: "yes" | "no") =>
    run(async () => {
      const said = await api<{ ownersMustConfirm?: boolean }>(`/me/sale-reports/${id}`, {
        method: "POST",
        body: { answer: value },
      });
      setAnswered(said.ownersMustConfirm ? "waits" : value);
      reload();
    });
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  if (!data.items.length && !answered) return null;
  return (
    <section className={ui.section}>
      <h2>{t("Please confirm", "कृपया पुष्टि करें")}</h2>
      <Problem error={fault} lang={lang} />
      {answered && (
        <p role="status">
          {answered === "yes"
            ? t("Thank you. The other offers are closed.", "धन्यवाद। बाकी प्रस्ताव बंद कर दिए गए।")
            : answered === "waits"
              ? t("Thank you. We are asking the other owners too.", "धन्यवाद। हम बाकी मालिकों से भी पूछ रहे हैं।")
              : t("Thank you. Our staff will look into it.", "धन्यवाद। हमारे कर्मचारी इसकी जाँच करेंगे।")}
        </p>
      )}
      <ul className={ui.items}>
        {shown.map((item) => {
          const what = `${typeName(lang, item.type)}, ${(lang === "hi" && item.nameHi) || item.nameEn}`;
          const sold = item.reason === "sold";
          return (
            <li key={item.id}>
              <p>
                <strong>{what}</strong>
              </p>
              <p>
                {sold
                  ? t(
                      `${item.sellerName} says it is sold. Is that right?`,
                      `${item.sellerName} के अनुसार यह बिक गई है। क्या यह सही है?`,
                    )
                  : t(
                      `${item.sellerName} says it is let. Is that right?`,
                      `${item.sellerName} के अनुसार यह किराए पर दे दी गई है। क्या यह सही है?`,
                    )}
              </p>
              <p className={ui.help}>
                {t(
                  `Answer by ${day(item.answerBy, lang)}. Without an answer, the other offers stay open.`,
                  `${day(item.answerBy, lang)} तक जवाब दें। जवाब न मिलने पर बाकी प्रस्ताव खुले रहेंगे।`,
                )}
              </p>
              <div className={ui.row}>
                <button type="button" className={ui.button} disabled={busy} onClick={() => answer(item.id, "yes")}>
                  {sold ? t("Yes, it is sold", "हाँ, बिक गई है") : t("Yes, it is let", "हाँ, किराए पर दे दी है")}
                </button>
                <button
                  type="button"
                  className={`${ui.button} ${ui.danger}`}
                  disabled={busy}
                  onClick={() => answer(item.id, "no")}
                >
                  {t("No, that is wrong", "नहीं, यह गलत है")}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {more}
    </section>
  );
}
