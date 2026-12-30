"use client";

import { useState } from "react";
import { Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { checkName, pick } from "@/lib/text";
import type { OwnOffer } from "@/lib/types";

interface Reply {
  needed: boolean;
  asked: string | null;
  answer: boolean;
  last: { createdAt: string; expiresAt: string; sentAt: string | null } | null;
  hours: number;
}

/** The link that opens the camera at the property, for the seller or for somebody who is there. */
export function CaptureLink({ lang, offer, changed }: { lang: Language; offer: OwnOffer; changed: () => void }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<Reply>(`/offers/${offer.id}/capture`);
  const [link, setLink] = useState<string | null>(null);
  const [mine, setMine] = useState(false);
  const [copied, setCopied] = useState(false);
  const { busy, error: fault, run } = useAction();
  if (!data) return <Problem error={error} lang={lang} retry={reload} />;
  if (!data.needed) return null;
  const make = () =>
    run(async () => {
      const made = await api<{ token: string }>(`/offers/${offer.id}/capture`, { method: "POST", body: {} });
      setLink(`${location.origin}/${lang}/capture#${made.token}`);
      reload();
    });
  const words = t("Please make photos at the property with this link:", "कृपया इस लिंक से संपत्ति पर फ़ोटो खींचें:");
  return (
    <section className={ui.stack} id="capture">
      <h3>{checkName(lang, "capture")}</h3>
      {data.asked && (
        <p className={ui.note}>
          {t("Our staff ask for new ones:", "हमारे कर्मचारी नई फ़ोटो माँगते हैं:")} {data.asked}
        </p>
      )}
      <p>
        {t(
          `Make a few photos and a short video while you stand at the property. It takes about two minutes and shows buyers that the listing is real. If you are elsewhere, send the link to somebody who is there. They need no account. It works once, for ${data.hours} hours.`,
          `संपत्ति पर खड़े होकर कुछ फ़ोटो और एक छोटा वीडियो बनाएँ। इसमें लगभग दो मिनट लगते हैं और खरीदारों को पता चलता है कि लिस्टिंग असली है। आप कहीं और हैं, तो लिंक वहाँ मौजूद किसी व्यक्ति को भेजें। उन्हें खाते की ज़रूरत नहीं। यह एक बार, ${data.hours} घंटे तक चलता है।`,
        )}
      </p>
      {data.last?.sentAt && (
        <p role="status">
          {t("Received", "मिल गया")} {dayTime(data.last.sentAt, lang)}
        </p>
      )}
      <Problem error={fault} lang={lang} />
      {link ? (
        <div className={ui.row}>
          <a className={ui.button} href={link}>
            {t("I am at the property", "मैं संपत्ति पर हूँ")}
          </a>
          <button
            type="button"
            className={`${ui.button} ${ui.quiet}`}
            onClick={() =>
              navigator.share
                ? navigator.share({ text: `${words} ${link}` }).catch(() => {})
                : navigator.clipboard.writeText(link).then(
                    () => setCopied(true),
                    () => {},
                  )
            }
          >
            {t("Send the link to somebody", "किसी को लिंक भेजें")}
          </button>
          <span role="status">{copied && t("The link is copied.", "लिंक कॉपी हो गया।")}</span>
        </div>
      ) : (
        <button type="button" className={ui.button} disabled={busy} onClick={make}>
          {data.last ? t("Make a new link", "नया लिंक बनाएँ") : t("Make the link", "लिंक बनाएँ")}
        </button>
      )}
      {data.answer && (
        <form
          className={ui.stack}
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              await api(`/offers/${offer.id}/capture/answer`, { method: "POST", body: { mine: true } });
              reload();
              changed();
            });
          }}
        >
          <label className={ui.tick}>
            <input type="checkbox" required checked={mine} onChange={(event) => setMine(event.target.checked)} />
            <span>
              {t(
                "This is my property and it looks like this. I accept that my account is closed if this is false.",
                "यह मेरी संपत्ति है और ऐसी ही दिखती है। यह गलत हो तो मेरा खाता बंद किया जाए, यह मुझे मंज़ूर है।",
              )}
            </span>
          </label>
          <button type="submit" className={ui.button} disabled={busy || !mine}>
            {t("Confirm", "पुष्टि करें")}
          </button>
        </form>
      )}
    </section>
  );
}
