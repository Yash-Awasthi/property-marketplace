"use client";

import { useState } from "react";
import { Field, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useConsent, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { ask } from "@/lib/ask";
import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { missingText, pick } from "@/lib/text";
import type { OwnOffer } from "@/lib/types";
import { Appeal } from "./removal";
import { why } from "./why";

export function Status({ lang, offer }: { lang: Language; offer: OwnOffer }) {
  const t = pick(lang);
  const reason = offer.closedReason;
  const byStaff = reason?.startsWith("staff:");
  return (
    <>
      {offer.status === "live" && (
        <div className={`${ui.note} ${ui.good} ${ui.section}`}>
          <p>
            <strong>{t("Everyone can see this offer.", "यह प्रस्ताव सबको दिख रहा है।")}</strong>{" "}
            {t(
              `In the last 30 days: ${offer.last30Days.views} views, ${offer.last30Days.contacts} ${offer.last30Days.contacts === 1 ? "enquiry" : "enquiries"}.`,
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
            <strong>{t("Nobody can see this offer now.", "यह प्रस्ताव अभी किसी को नहीं दिख रहा।")}</strong>{" "}
            {byStaff && t("Our staff paused it:", "हमारे कर्मचारी ने रोका है:")}{" "}
            {reason
              ? why(lang, reason)
              : t("You have not confirmed that it is still available.", "आपने उपलब्धता की पुष्टि नहीं की।")}
          </p>
          {reason === "state_closed" && (
            <p>{t("It comes back by itself when we open again.", "सेवा फिर शुरू होने पर यह अपने आप दिखेगा।")}</p>
          )}
          {reason === "account_restricted" && (
            <a href={`/${lang}/appeal`}>{t("See why and appeal", "कारण देखें और अपील करें")}</a>
          )}
          {byStaff && <Appeal lang={lang} path={`/decisions/${offer.id}/appeal`} />}
        </div>
      )}
      {["draft", "closed", "expired"].includes(offer.status) && reason && reason !== offer.staffHold && (
        <p className={`${ui.note} ${ui.section}`}>{why(lang, reason)}</p>
      )}
      {["draft", "closed", "expired"].includes(offer.status) && offer.staffHold && (
        <div className={`${ui.note} ${ui.section}`}>
          <p>
            {t("Our staff paused it:", "हमारे कर्मचारी ने रोका है:")} {why(lang, offer.staffHold)}
          </p>
          <Appeal lang={lang} path={`/decisions/${offer.id}/appeal`} />
        </div>
      )}
    </>
  );
}

/** Where on the page each missing part is put right. */
const PLACE: Record<string, string> = {
  price: "terms",
  rooms: "rooms",
  deposit: "terms",
  maintenance: "terms",
  available_from: "terms",
  notice_period: "terms",
  tribal_land: "terms",
  ownership: "terms",
  photos: "media",
  authority: "proof",
  identity: "proof",
  bedrooms: "property",
};

export function Submit({
  lang,
  offer,
  act,
  busy,
  reload,
}: {
  lang: Language;
  offer: OwnOffer;
  act: (path: string, body?: object) => void;
  busy: boolean;
  reload: () => void;
}) {
  const t = pick(lang);
  return (
    <section className={ui.section} id="send">
      <h2>{t("Check and send", "जाँचें और भेजें")}</h2>
      {offer.missing.length > 0 ? (
        <>
          <p>{t("Still missing:", "अभी बाकी:")}</p>
          <ul className={ui.points}>
            {offer.missing.map((item) => (
              <li key={item}>
                {PLACE[item] ? <a href={`#${PLACE[item]}`}>{missingText(lang, item)}</a> : missingText(lang, item)}
              </li>
            ))}
          </ul>
          {offer.missing.includes("public_place") && <PublicPlace lang={lang} id={offer.id} reload={reload} />}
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
        disabled={busy || offer.missing.length > 0 || offer.staffHold !== null}
        onClick={() => act("submit")}
      >
        {t("Send for checks", "जाँच के लिए भेजें")}
      </button>
    </section>
  );
}

/** For drafts made before this question was asked while listing. */
function PublicPlace({ lang, id, reload }: { lang: Language; id: string; reload: () => void }) {
  const t = pick(lang);
  const [agreed, setAgreed] = useState(false);
  const { busy, error, run } = useAction();
  const consent = useConsent();
  if (!consent.data) return <Waiting error={consent.error} lang={lang} retry={consent.reload} />;
  const { version, [lang]: words } = consent.data.publicPlace;
  return (
    <div className={ui.stack}>
      <label className={ui.tick}>
        <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
        <span>{words}</span>
      </label>
      <Problem error={error} lang={lang} />
      <button
        type="button"
        className={`${ui.button} ${ui.quiet}`}
        disabled={busy || !agreed}
        onClick={() =>
          run(async () => {
            await api(`/offers/${id}/public-place`, { method: "POST", body: { publicPlace: version } });
            reload();
          })
        }
      >
        {t("Save my answer", "मेरा जवाब सहेजें")}
      </button>
    </div>
  );
}

interface Buyer {
  id: string;
  name: string;
  visited: boolean;
}

/** Who took it. A buyer from a chat is asked once, and three confirmed deals make a verified seller. */
function Closing({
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
  const sale = offer.intent === "sale";
  const { data } = useLoad<{ items: Buyer[] }>(`/offers/${offer.id}/buyers`);
  const [who, setWho] = useState("");
  return (
    <form
      className={ui.stack}
      onSubmit={(event) => {
        event.preventDefault();
        act("close", { reason: sale ? "sold" : "let", ...(who && { conversationId: who }) });
      }}
    >
      <Field
        label={sale ? t("Who bought it?", "किसने खरीदी?") : t("Who rented it?", "किसने किराए पर ली?")}
        help={t(
          "If the person wrote to you here, choose the name. We ask them once whether it is right. Three confirmed deals make you a verified seller.",
          "अगर उस व्यक्ति ने आपको यहाँ लिखा था, तो नाम चुनें। हम उनसे एक बार पूछेंगे कि क्या यह सही है। तीन पुष्ट सौदों से आप सत्यापित विक्रेता बनते हैं।",
        )}
      >
        {(field) => (
          <select {...field} className={ui.input} value={who} onChange={(event) => setWho(event.target.value)}>
            <option value="">{t("Someone I found outside this site", "कोई और, जो इस साइट से नहीं मिला")}</option>
            {data?.items.map((buyer) => (
              <option key={buyer.id} value={buyer.id}>
                {buyer.name}
                {buyer.visited && t(", visited", ", देखने आए")}
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className={ui.row}>
        <button type="submit" className={ui.button} disabled={busy}>
          {t("Close the offer", "प्रस्ताव बंद करें")}
        </button>
        <span className={ui.help}>{t("You can open it again later.", "बाद में फिर खोल सकते हैं।")}</span>
      </div>
    </form>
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
  // What staff paused, only staff bring back.
  const confirmable = ["live", "paused"].includes(offer.status) && !offer.staffHold;
  const [closing, setClosing] = useState(false);
  const pg = offer.type === "pg";
  const full = offer.status === "paused" && offer.closedReason === "full";
  return (
    <section className={ui.section}>
      <h2>{t("Is it still available?", "क्या यह अभी उपलब्ध है?")}</h2>
      {pg && open && (
        <p>
          {t("When beds are taken or become free,", "बेड भरने या खाली होने पर")}{" "}
          <a href="#rooms">{t("change the free beds", "खाली बेड बदलें")}</a>.
        </p>
      )}
      <div className={ui.row}>
        {confirmable && !full && (
          <button type="button" className={ui.button} disabled={busy} onClick={() => act("confirm-availability")}>
            {t("Yes, still available", "हाँ, अभी उपलब्ध है")}
          </button>
        )}
        {open && (
          <>
            {!pg && (
              <button
                type="button"
                className={`${ui.button} ${ui.quiet}`}
                disabled={busy}
                aria-expanded={closing}
                onClick={() => setClosing(!closing)}
              >
                {offer.intent === "sale" ? t("It is sold", "बिक गई") : t("It is let", "किराए पर दे दी")}
              </button>
            )}
            <button
              type="button"
              className={`${ui.button} ${ui.danger}`}
              disabled={busy}
              onClick={async () =>
                (await ask(
                  t("Withdraw this offer?", "यह प्रस्ताव वापस लें?"),
                  t("Yes, withdraw", "हाँ, वापस लें"),
                  t("Buyers will no longer see it.", "खरीदारों को यह फिर नहीं दिखेगा।"),
                )) && act("close", { reason: "withdrawn" })
              }
            >
              {t("Withdraw", "वापस लें")}
            </button>
          </>
        )}
        {(offer.status === "closed" || offer.status === "expired") && !offer.staffHold && (
          <button type="button" className={ui.button} disabled={busy} onClick={() => act("reopen")}>
            {offer.closedReason === "sold"
              ? t("The sale fell through, open it again", "बिक्री पूरी नहीं हुई, फिर खोलें")
              : t("Open it again", "फिर खोलें")}
          </button>
        )}
      </div>
      {open && closing && <Closing lang={lang} offer={offer} act={act} busy={busy} />}
    </section>
  );
}
