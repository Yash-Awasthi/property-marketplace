"use client";

import { useState } from "react";
import { DocumentUpload } from "@/components/document-upload";
import { Badge, Problem, Waiting } from "@/components/forms";
import { Nothing } from "@/components/nothing";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day } from "@/lib/format";
import { pick, typeName } from "@/lib/text";
import type { SectionProps } from "../section";
import { why } from "./offer/why";

interface Deal {
  id: string;
  offerId: string;
  offerStatus: string;
  reason: "sold" | "let";
  /** This person is the seller. */
  mine: boolean;
  other: string | null;
  sellerSaid: "yes" | "no" | null;
  buyerSaid: "yes" | "no" | null;
  byPaper: boolean;
  counts: boolean;
  createdAt: string;
  type: string;
  nameEn: string;
  nameHi: string | null;
  paper: { result: string; note: string | null } | null;
}
interface Reply {
  items: Deal[];
  trust: { deals: number; byPaper: boolean; verified: boolean };
}

/** What was sold or let, as both sides say it, and how far the mark of a verified seller is. */
export function Deals({ lang }: SectionProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<Reply>("/me/deals");
  const { busy, error: fault, run } = useAction();
  const [close, setClose] = useState("");
  const answer = (deal: Deal, said: "yes" | "no") =>
    run(async () => {
      const reply = await api<{ closeNow: boolean }>(`/me/deals/${deal.id}`, {
        method: "POST",
        body: { answer: said },
      });
      setClose(reply.closeNow ? deal.offerId : "");
      reload();
    });
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const { trust } = data;
  const sells = data.items.some((deal) => deal.mine);
  const question = (deal: Deal) =>
    deal.mine
      ? t(`Did ${deal.other} take this property?`, `क्या ${deal.other} ने यह संपत्ति ली?`)
      : deal.reason === "sold"
        ? t("Did you buy this property?", "क्या आपने यह संपत्ति खरीदी?")
        : t("Did you rent this property?", "क्या आपने यह संपत्ति किराए पर ली?");
  return (
    <>
      <h1>{t("Deals", "सौदे")}</h1>
      {sells && (
        <p className={`${ui.note} ${trust.verified ? ui.good : ""}`}>
          {trust.verified
            ? t(
                `You are a verified seller with ${trust.deals} confirmed deals. New listings except land are public as soon as the checks pass.`,
                `आप ${trust.deals} पुष्ट सौदों वाले सत्यापित विक्रेता हैं। ज़मीन के अलावा नए प्रस्ताव जाँच पूरी होते ही सबको दिखेंगे।`,
              )
            : t(
                `${Math.min(trust.deals, 3)} of 3 confirmed deals. With three you are a verified seller, and your listings no longer wait for our staff.`,
                `3 में से ${Math.min(trust.deals, 3)} सौदों की पुष्टि हुई। तीन होने पर आप सत्यापित विक्रेता हैं, और आपके प्रस्ताव हमारे कर्मचारियों का इंतज़ार नहीं करते।`,
              )}{" "}
          {!trust.byPaper &&
            t("One of them needs a registered deed or agreement.", "उनमें से एक के लिए रजिस्ट्री या पंजीकृत किरायानामा चाहिए।")}
        </p>
      )}
      <Problem error={fault} lang={lang} />
      {close && (
        <p className={ui.note} role="status">
          {t("Then please close the listing, so that nobody else asks.", "तो कृपया प्रस्ताव बंद करें, ताकि और कोई न पूछे।")}{" "}
          <a href={`/${lang}/account/offers/${close}`}>{t("Open the listing", "प्रस्ताव खोलें")}</a>
        </p>
      )}
      {data.items.length === 0 && (
        <Nothing>
          <p>
            {t(
              "Nothing yet. When a property is sold or let, the seller says so here and the buyer confirms it.",
              "अभी कुछ नहीं। संपत्ति बिकने या किराए पर जाने पर विक्रेता यहाँ बताता है और खरीदार पुष्टि करता है।",
            )}
          </p>
        </Nothing>
      )}
      <ul className={ui.items}>
        {data.items.map((deal) => {
          const asked = deal.mine ? deal.sellerSaid === null : deal.buyerSaid === null && deal.sellerSaid !== "no";
          return (
            <li key={deal.id}>
              <div className={`${ui.row} ${ui.between}`}>
                <strong>
                  {typeName(lang, deal.type)}, {(lang === "hi" && deal.nameHi) || deal.nameEn}
                </strong>
                <Badge tone={deal.counts ? "good" : "wait"}>
                  {deal.counts
                    ? t("Confirmed", "पुष्टि हुई")
                    : deal.sellerSaid === "no" || deal.buyerSaid === "no"
                      ? t("No deal", "सौदा नहीं")
                      : t("Not confirmed", "पुष्टि नहीं हुई")}
                </Badge>
              </div>
              <p className={ui.help}>
                {deal.other && `${deal.other}, `}
                {day(deal.createdAt, lang)}
                {deal.counts && deal.byPaper && t(". By a paper", "। कागज़ से")}
                {!deal.counts &&
                  deal.buyerSaid === "yes" &&
                  deal.sellerSaid === "yes" &&
                  t(
                    ". It counts only after a visit that was arranged here, and from a buyer with a checked phone number",
                    "। यह तभी गिना जाता है जब विज़िट यहाँ तय हुई हो और खरीदार का फ़ोन नंबर जाँचा गया हो",
                  )}
              </p>
              {asked && (
                <>
                  <p>{question(deal)}</p>
                  <div className={ui.row}>
                    <button type="button" className={ui.button} disabled={busy} onClick={() => answer(deal, "yes")}>
                      {t("Yes", "हाँ")}
                    </button>
                    <button
                      type="button"
                      className={`${ui.button} ${ui.quiet}`}
                      disabled={busy}
                      onClick={() => answer(deal, "no")}
                    >
                      {t("No", "नहीं")}
                    </button>
                  </div>
                </>
              )}
              {deal.mine && deal.sellerSaid === "yes" && !deal.byPaper && (
                <>
                  {deal.paper?.result === "pending" && (
                    <p>{t("Our staff are reading your paper.", "हमारे कर्मचारी आपका कागज़ पढ़ रहे हैं।")}</p>
                  )}
                  {deal.paper?.result === "failed" && <p>{why(lang, deal.paper.note ?? "")}</p>}
                  {deal.paper?.result !== "pending" && (
                    <details>
                      <summary>{t("Prove it with a paper", "कागज़ से साबित करें")}</summary>
                      <DocumentUpload
                        lang={lang}
                        kind="checklist"
                        label={t("Registered deed or rent agreement", "रजिस्ट्री या पंजीकृत किरायानामा")}
                        help={t(
                          "Cover the names of others, identity numbers and the price. The file is deleted after we have read it.",
                          "दूसरों के नाम, पहचान संख्या और कीमत ढक दें। पढ़ने के बाद फ़ाइल मिटा दी जाती है।",
                        )}
                        onUploaded={async (documentId) => {
                          await api(`/me/deals/${deal.id}/paper`, { method: "POST", body: { documentId } });
                          reload();
                        }}
                      />
                    </details>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
