"use client";

import { Badge, Problem, toneOf, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day, priceRange } from "@/lib/format";
import { pick } from "@/lib/text";
import type { SectionProps } from "../[[...path]]/page";
import { OwnerTitle } from "./offer/owner-title";

interface Request {
  id: string;
  result: string;
  grantedBy: string | null;
  revokedAt: string | null;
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

export function Requests({ lang }: SectionProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Request[] }>("/me/consent-requests");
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
      <div className={ui.section}>
        <Problem error={fault} lang={lang} />
        {!data && <Waiting error={error} lang={lang} retry={reload} />}
        {data?.items.length === 0 && <p>{t("No requests.", "कोई अनुरोध नहीं।")}</p>}
        <ul className={ui.items}>
          {data?.items.map((item) => {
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
                          : t("You said no", "आपने मना किया")}
                  </Badge>
                </div>
                <p>
                  {item.typedAddress}
                  {item.pricePaise && `, ${priceRange(item.pricePaise, item.pricePaise, lang, item.intent === "rent")}`}
                </p>
                <p className={ui.help}>{day(item.createdAt, lang)}</p>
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
      </div>
    </>
  );
}
