"use client";

import ui from "@/components/ui.module.css";
import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { missingText, pick } from "@/lib/text";
import type { OwnOffer } from "@/lib/types";

export function Status({ lang, offer }: { lang: Language; offer: OwnOffer }) {
  const t = pick(lang);
  return (
    <>
      {offer.status === "live" && (
        <div className={`${ui.note} ${ui.good} ${ui.section}`}>
          <p>
            <strong>{t("Everyone can see this offer.", "यह प्रस्ताव सबको दिख रहा है।")}</strong>{" "}
            {t(
              `In the last 30 days: ${offer.last30Days.views} views, ${offer.last30Days.contacts} enquiries.`,
              `पिछले 30 दिन: ${offer.last30Days.views} बार देखा गया, ${offer.last30Days.contacts} पूछताछ।`,
            )}
          </p>
          <div className={ui.row}>
            <a href={`/${lang}/property/${offer.propertyId}`}>{t("Open the public page", "सार्वजनिक पेज खोलें")}</a>
            {offer.availabilityConfirmedAt && (
              <span className={ui.help}>
                {t("Confirmed available", "उपलब्धता की पुष्टि")} {day(offer.availabilityConfirmedAt, lang)}
              </span>
            )}
          </div>
        </div>
      )}
      {offer.status === "paused" && (
        <div className={`${ui.note} ${ui.section}`}>
          <p>
            {t(
              "Hidden, because you have not confirmed that it is still available.",
              "छिपा हुआ है, क्योंकि आपने उपलब्धता की पुष्टि नहीं की।",
            )}
          </p>
        </div>
      )}
    </>
  );
}

export function Submit({
  lang,
  offer,
  act,
  busy,
}: {
  lang: Language;
  offer: OwnOffer;
  act: (path: string, body?: object) => void;
  busy: boolean;
}) {
  const t = pick(lang);
  return (
    <section className={ui.section}>
      <h2>{t("Check and send", "जाँचें और भेजें")}</h2>
      {offer.missing.length > 0 ? (
        <>
          <p>{t("Still missing:", "अभी बाकी:")}</p>
          <ul>
            {offer.missing.map((item) => (
              <li key={item}>{missingText(lang, item)}</li>
            ))}
          </ul>
        </>
      ) : (
        <p>
          {t(
            "Everything is here. It becomes public by itself when all checks pass.",
            "सब कुछ तैयार है। सभी जाँचें सही होने पर यह अपने आप दिखने लगेगा।",
          )}
        </p>
      )}
      <button
        type="button"
        className={ui.button}
        disabled={busy || offer.missing.length > 0}
        onClick={() => act("submit")}
      >
        {t("Send for checks", "जाँच के लिए भेजें")}
      </button>
    </section>
  );
}

export function Availability({
  lang,
  offer,
  open,
  act,
  busy,
}: {
  lang: Language;
  offer: OwnOffer;
  open: boolean;
  act: (path: string, body?: object) => void;
  busy: boolean;
}) {
  const t = pick(lang);
  return (
    <section className={ui.section}>
      <h2>{t("Is it still available?", "क्या यह अभी उपलब्ध है?")}</h2>
      <div className={ui.row}>
        {(offer.status === "live" || offer.status === "paused") && (
          <button type="button" className={ui.button} disabled={busy} onClick={() => act("confirm-availability")}>
            {t("Yes, still available", "हाँ, अभी उपलब्ध है")}
          </button>
        )}
        {open && (
          <>
            <button
              type="button"
              className={`${ui.button} ${ui.quiet}`}
              disabled={busy}
              onClick={() =>
                confirm(t("Close this offer? You can open it again later.", "यह प्रस्ताव बंद करें? बाद में फिर खोल सकते हैं।")) &&
                act("close", { reason: offer.intent === "sale" ? "sold" : "let" })
              }
            >
              {offer.intent === "sale" ? t("It is sold", "बिक गई") : t("It is let", "किराए पर दे दी")}
            </button>
            <button
              type="button"
              className={`${ui.button} ${ui.danger}`}
              disabled={busy}
              onClick={() =>
                confirm(t("Withdraw this offer?", "यह प्रस्ताव वापस लें?")) && act("close", { reason: "withdrawn" })
              }
            >
              {t("Withdraw", "वापस लें")}
            </button>
          </>
        )}
        {(offer.status === "closed" || offer.status === "expired") && (
          <button type="button" className={ui.button} disabled={busy} onClick={() => act("reopen")}>
            {t("Open it again", "फिर खोलें")}
          </button>
        )}
      </div>
    </section>
  );
}
