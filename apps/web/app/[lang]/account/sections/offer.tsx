"use client";

import { useEffect } from "react";
import { Badge, Problem, toneOf, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { area } from "@/lib/format";
import { pick, statusName, typeName } from "@/lib/text";
import type { Me, OwnOffer } from "@/lib/types";
import type { SectionProps } from "../[[...path]]/page";
import { MediaManager } from "./media-manager";
import { Checks } from "./offer/checklist";
import { Authority } from "./offer/owner";
import { Proofs } from "./offer/proof";
import { Removed } from "./offer/removal";
import { Availability, Status, Submit } from "./offer/steps";
import { Terms } from "./offer/terms";
import { Appointments } from "./offer/video-check";
import { Checklist, Correction, OpeningNotice } from "./offer-extras";

export function Offer({ lang, id }: SectionProps) {
  const t = pick(lang);
  const { data: offer, error, reload, setData } = useLoad<OwnOffer>(`/offers/${id}`);
  const me = useLoad<Me>("/me");
  const { busy, error: fault, run } = useAction();
  const waiting = offer?.status === "checking" || offer?.media.some((item) => item.state === "checking");
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(reload, 5000);
    return () => clearInterval(timer);
  }, [waiting, reload]);
  if (!offer) return <Waiting error={error} lang={lang} retry={reload} />;

  const act = (path: string, body: object = {}) =>
    run(async () => {
      await api(`/offers/${id}/${path}`, { method: "POST", body });
      reload();
    });
  const open = ["draft", "checking", "live", "paused"].includes(offer.status);
  const land = offer.type === "plot" || offer.type === "farmland";

  return (
    <>
      <div className={`${ui.row} ${ui.between}`}>
        <h1>{typeName(lang, offer.type)}</h1>
        <Badge tone={toneOf(offer.status)}>{statusName(lang, offer.status)}</Badge>
      </div>
      <p className={ui.lead}>
        {offer.typedAddress}, {area(offer.areaSqft, lang)},{" "}
        {offer.intent === "sale" ? t("for sale", "बिक्री के लिए") : t("for rent", "किराए के लिए")}
      </p>
      <Problem error={fault} lang={lang} />
      {fault?.code === "STATE_CLOSED" && <OpeningNotice lang={lang} state={offer.stateCode} />}

      <Status lang={lang} offer={offer} />
      {offer.status === "removed" && <Removed lang={lang} offer={offer} />}

      {["checking", "live", "paused"].includes(offer.status) && <Checks lang={lang} offer={offer} />}

      {open && (
        <>
          <Terms key={offer.id} lang={lang} offer={offer} onSaved={setData} />
          <section className={ui.section}>
            <h2>{t("Photos and other media", "फ़ोटो और दूसरी चीज़ें")}</h2>
            <MediaManager lang={lang} offer={offer} reload={reload} land={land} />
          </section>

          <section className={ui.section}>
            <h2>{t("Proof", "सबूत")}</h2>
            <p className={ui.lead}>
              {t(
                "Papers are kept locked. Only you and the reviewer of your case can open them, each opening is recorded, and they are deleted after the check.",
                "कागज़ ताले में रहते हैं। केवल आप और आपका जाँचकर्ता खोल सकते हैं, हर बार दर्ज होता है, और जाँच के बाद मिटा दिए जाते हैं।",
              )}
            </p>
            <Proofs lang={lang} offer={offer} me={me} />
            <Authority lang={lang} offer={offer} reload={reload} />
            <Appointments lang={lang} offer={offer} land={land} act={act} busy={busy} />
          </section>
          <Checklist lang={lang} offer={offer} reload={reload} />
          {offer.status !== "draft" && <Correction lang={lang} offer={offer} />}
        </>
      )}

      {offer.status === "draft" && <Submit lang={lang} offer={offer} act={act} busy={busy} />}

      {offer.status !== "draft" && offer.status !== "removed" && (
        <Availability lang={lang} offer={offer} open={open} act={act} busy={busy} />
      )}
    </>
  );
}
