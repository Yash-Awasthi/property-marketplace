"use client";

import { useCallback, useEffect } from "react";
import { Badge, Problem, toneOf, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { ask } from "@/lib/ask";
import { sizeOf } from "@/lib/format";
import { pick, statusName, typeName } from "@/lib/text";
import type { Me } from "@/lib/types";
import type { SectionProps } from "../section";
import { MediaManager } from "./media-manager";
import { CaptureLink } from "./offer/capture-link";
import { Checks } from "./offer/checklist";
import { HandOver } from "./offer/hand-over";
import { Others } from "./offer/others";
import { Authority } from "./offer/owner";
import { Preview } from "./offer/preview";
import { ProjectEditor } from "./offer/project";
import { Proofs } from "./offer/proof";
import { EditProperty } from "./offer/property";
import { Removed } from "./offer/removal";
import { Rooms } from "./offer/rooms";
import { Availability, Status, Submit } from "./offer/steps";
import { Terms } from "./offer/terms";
import { Appointments } from "./offer/video-check";
import type { SellerOffer } from "./offer/why";
import { Checklist, Correction, OpeningNotice } from "./offer-extras";

/** What a correction starts from. A half-typed one stays while these stay. */
const factsOf = (offer: SellerOffer) =>
  [offer.typedAddress, offer.pinCode, offer.latitude, offer.longitude, offer.areaSqft].join("|");

export function Offer({ lang, id }: SectionProps) {
  const t = pick(lang);
  const { data: offer, error, reload, setData } = useLoad<SellerOffer>(`/offers/${id}`);
  const me = useLoad<Me>("/me");
  const { busy, error: fault, run } = useAction();
  // A file that waits for a person can take days, so it is not asked about again and again.
  const waiting =
    offer?.status === "checking" ||
    offer?.media.some((item) => item.state === "checking" && item.rejectedReason !== "looked_at");
  const reloadMe = me.reload;
  /** What was sent can change both what the person has proved and what the offer still misses. */
  const refresh = useCallback(() => {
    reload();
    reloadMe();
  }, [reload, reloadMe]);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [waiting, refresh]);
  if (!offer) return <Waiting error={error} lang={lang} retry={reload} />;

  const act = (path: string, body: object = {}) =>
    run(async () => {
      await api(`/offers/${id}/${path}`, { method: "POST", body });
      reload();
    });
  const open = ["draft", "checking", "live", "paused"].includes(offer.status);
  const land = offer.type === "plot" || offer.type === "farmland";

  if (offer.claim) {
    const proven = offer.authority.some(
      (row) =>
        row.kind === "title" &&
        row.result === "passed" &&
        !row.revokedAt &&
        !(row.expiresAt && Date.parse(row.expiresAt) < Date.now()),
    );
    return (
      <>
        <div className={`${ui.row} ${ui.between}`}>
          <h1>{t("My property", "मेरी संपत्ति")}</h1>
          {open && (
            <Badge tone={proven ? "good" : "wait"}>
              {proven ? t("Papers checked", "कागज़ जाँचे गए") : t("Not proved yet", "अभी साबित नहीं")}
            </Badge>
          )}
        </div>
        <p className={ui.lead}>
          {typeName(lang, offer.type)}, {offer.typedAddress}.{" "}
          <a href={`/${lang}/property/${offer.propertyId}`}>{t("Open the public page", "सार्वजनिक पेज खोलें")}</a>
        </p>
        <Problem error={fault} lang={lang} />
        {open && (
          <>
            <Others lang={lang} propertyId={offer.propertyId} />
            <section className={ui.section} id="proof">
              <h2>{t("Proof", "सबूत")}</h2>
              <p className={ui.lead}>
                {t(
                  "Papers are kept locked. Only you and the reviewer of your case can open them. Your rights over the property start when both have passed.",
                  "कागज़ ताले में रहते हैं। केवल आप और आपका जाँचकर्ता खोल सकते हैं। दोनों सही होने पर संपत्ति पर आपके अधिकार शुरू होते हैं।",
                )}
              </p>
              <Proofs lang={lang} offer={offer} me={me.data} onSent={refresh} />
              <Authority lang={lang} offer={offer} reload={reload} />
            </section>
            <section className={ui.section}>
              <h2>{t("What do you want to do?", "आप क्या करना चाहते हैं?")}</h2>
              <div className={ui.row}>
                <button type="button" className={ui.button} disabled={busy} onClick={() => act("list")}>
                  {t("List it for sale myself", "खुद बिक्री के लिए डालें")}
                </button>
                {proven && (
                  <button
                    type="button"
                    className={`${ui.button} ${ui.quiet}`}
                    disabled={busy}
                    onClick={async () =>
                      (await ask(
                        t("Close every sale offer of this property?", "इस संपत्ति के सभी बिक्री प्रस्ताव बंद करें?"),
                        t("Yes, it is sold", "हाँ, बिक गई"),
                      )) && act("close", { reason: "sold" })
                    }
                  >
                    {t("It is sold", "बिक गई")}
                  </button>
                )}
                <button
                  type="button"
                  className={`${ui.button} ${ui.danger}`}
                  disabled={busy}
                  onClick={async () =>
                    (await ask(t("Withdraw your claim?", "अपना दावा वापस लें?"), t("Yes, withdraw", "हाँ, वापस लें"))) &&
                    act("close", { reason: "withdrawn" })
                  }
                >
                  {t("Withdraw the claim", "दावा वापस लें")}
                </button>
              </div>
            </section>
          </>
        )}
        {offer.status === "closed" && !offer.staffHold && (
          <button type="button" className={ui.button} disabled={busy} onClick={() => act("reopen")}>
            {t("Open it again", "फिर खोलें")}
          </button>
        )}
      </>
    );
  }

  return (
    <>
      <div className={`${ui.row} ${ui.between}`}>
        <h1>{typeName(lang, offer.type)}</h1>
        <Badge tone={toneOf(offer.status)}>{statusName(lang, offer.status)}</Badge>
      </div>
      <p className={ui.lead}>
        {offer.typedAddress}, {sizeOf(offer, lang)},{" "}
        {offer.intent === "sale" ? t("for sale", "बिक्री के लिए") : t("for rent", "किराए के लिए")}
      </p>
      <Problem error={fault} lang={lang} />
      {(fault?.code === "STATE_CLOSED" || offer.closedReason === "state_closed") && (
        <OpeningNotice lang={lang} state={offer.stateCode} />
      )}

      <Status lang={lang} offer={offer} />
      {offer.status === "removed" && <Removed lang={lang} offer={offer} />}

      {offer.status === "draft" && <Submit lang={lang} offer={offer} act={act} busy={busy} reload={reload} />}
      {open && <Preview lang={lang} id={offer.id} />}
      {["checking", "live", "paused"].includes(offer.status) && <Checks lang={lang} offer={offer} />}

      {open && (
        <>
          {offer.type === "pg" && (
            <Rooms
              key={`rooms:${offer.id}`}
              lang={lang}
              offer={offer}
              onSaved={(next) => setData(next as SellerOffer)}
            />
          )}
          <Terms key={offer.id} lang={lang} offer={offer} onSaved={(next) => setData(next as SellerOffer)} />
          <section className={ui.section} id="media">
            <h2>{t("Photos and other media", "फ़ोटो और दूसरी चीज़ें")}</h2>
            <MediaManager lang={lang} offer={offer} reload={reload} land={land} />
          </section>

          <section className={ui.section} id="proof">
            <h2>{t("Proof", "सबूत")}</h2>
            <p className={ui.lead}>
              {t(
                "Papers are kept locked. Only you and the reviewer of your case can open them, and each opening is recorded. They are not deleted right after the check: identity and registration papers are kept for one year, and papers about this property while the offer is open and for one year after it closes.",
                "कागज़ ताले में रहते हैं। केवल आप और आपका जाँचकर्ता खोल सकते हैं, और हर बार दर्ज होता है। वे जाँच के तुरंत बाद नहीं मिटाए जाते: पहचान और पंजीकरण के कागज़ एक साल तक रखे जाते हैं, और इस संपत्ति के कागज़ प्रस्ताव खुला रहने तक और बंद होने के एक साल बाद तक।",
              )}
            </p>
            <Proofs lang={lang} offer={offer} me={me.data} onSent={refresh} />
            <Authority lang={lang} offer={offer} reload={reload} />
            <CaptureLink lang={lang} offer={offer} changed={reload} />
            <Appointments lang={lang} offer={offer} changed={reload} />
          </section>
          {offer.sellerRole === "owner" && <Others lang={lang} propertyId={offer.propertyId} />}
          <Checklist lang={lang} offer={offer} reload={reload} />
          {offer.organisationId && <HandOver lang={lang} offer={offer} reload={reload} />}
          {offer.type === "project" && offer.sellerRole === "builder" && <ProjectEditor {...{ lang, offer, reload }} />}
          {!offer.publishedAt && (
            <EditProperty lang={lang} offer={offer} onSaved={(next) => setData(next as SellerOffer)} />
          )}
          {offer.status !== "draft" && me.data?.id === offer.sellerId && (
            <Correction key={factsOf(offer)} lang={lang} offer={offer} />
          )}
        </>
      )}

      {offer.status !== "draft" && offer.status !== "removed" && (
        <Availability lang={lang} offer={offer} open={open} act={act} busy={busy} />
      )}
    </>
  );
}
