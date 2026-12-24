"use client";

import { type FormEvent, useState } from "react";
import { DocumentUpload } from "@/components/document-upload";
import { Badge, Field, Problem, toneOf } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import type { Language } from "@/lib/site";
import { pick, statusName } from "@/lib/text";
import type { OwnOffer } from "@/lib/types";
import { why } from "./offer/why";

interface Props {
  lang: Language;
  offer: OwnOffer;
}

export function Checklist({ lang, offer, reload }: Props & { reload: () => void }) {
  const t = pick(lang);
  if (!offer.checklist.length) return null;
  return (
    <section className={ui.section}>
      <h2>{t("Papers buyers ask for", "खरीदार ये कागज़ माँगते हैं")}</h2>
      <p className={ui.lead}>
        {t(
          "Optional. Buyers see only which papers were given and reviewed, never the papers.",
          "वैकल्पिक। खरीदार केवल यह देखते हैं कि कौन से कागज़ दिए और जाँचे गए, कागज़ नहीं।",
        )}
      </p>
      <ul className={ui.items}>
        {offer.checklist.map((paper) => (
          <li key={paper.kind}>
            <div className={`${ui.row} ${ui.between}`}>
              <strong>{paper[lang]}</strong>
              {paper.result && <Badge tone={toneOf(paper.result)}>{statusName(lang, paper.result)}</Badge>}
            </div>
            {paper.result === "failed" && paper.note && <p>{why(lang, paper.note)}</p>}
            {(paper.result === null || paper.result === "failed") && (
              <details>
                <summary>{t("Add this paper", "यह कागज़ जोड़ें")}</summary>
                <DocumentUpload
                  lang={lang}
                  kind="checklist"
                  label={paper[lang]}
                  onUploaded={async (documentId) => {
                    await api(`/offers/${offer.id}/papers`, { method: "POST", body: { kind: paper.kind, documentId } });
                    reload();
                  }}
                />
              </details>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The property page is shared by all its sellers, so a change goes to a reviewer. */
export function Correction({ lang, offer }: Props) {
  const t = pick(lang);
  const first = {
    typedAddress: offer.typedAddress,
    pinCode: offer.pinCode,
    latitude: String(offer.latitude),
    longitude: String(offer.longitude),
    areaSqft: String(offer.areaSqft),
  };
  const [form, setForm] = useState(first);
  const [reason, setReason] = useState("");
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();
  const changed = (Object.keys(first) as (keyof typeof first)[]).filter((key) => form[key].trim() !== first[key]);
  const invalid = (key: keyof typeof first) => {
    const value = form[key].trim();
    if (key === "typedAddress") return value.length < 10;
    if (key === "pinCode") return !/^[1-9][0-9]{5}$/.test(value);
    return value === "" || !Number.isFinite(Number(value)) || (key === "areaSqft" && Number(value) <= 0);
  };
  const wrong = changed.filter(invalid);
  const field = (key: keyof typeof first, label: string) => (
    <Field
      label={label}
      fault={wrong.includes(key) ? t("Check this value", "इसे जाँचें") : error?.fields[`proposed.${key}`]}
    >
      {(props) => (
        <input
          {...props}
          className={ui.input}
          required
          value={form[key]}
          onChange={(event) => setForm({ ...form, [key]: event.target.value })}
        />
      )}
    </Field>
  );
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (wrong.length) return;
    const proposed = Object.fromEntries(
      changed.map((key) => [key, key === "typedAddress" || key === "pinCode" ? form[key].trim() : Number(form[key])]),
    );
    if (
      await run(() =>
        api(`/properties/${offer.propertyId}/corrections`, {
          method: "POST",
          body: { proposed, reason: reason.trim() },
        }),
      )
    ) {
      setSent(true);
      setReason("");
    }
  };
  return (
    <details className={ui.section}>
      <summary>{t("Correct the address, pin or area", "पता, निशान या क्षेत्रफल ठीक करें")}</summary>
      <form className={ui.stack} onSubmit={send}>
        <p>
          {t(
            "All sellers share this page, so a reviewer looks first. Until then the old facts stay.",
            "यह पेज सभी विक्रेताओं का है, इसलिए पहले जाँचकर्ता देखता है। तब तक पुरानी जानकारी रहेगी।",
          )}
        </p>
        {field("typedAddress", t("Full address", "पूरा पता"))}
        <div className={ui.two}>
          {field("pinCode", t("PIN code", "पिन कोड"))}
          {field("areaSqft", t("Area in square feet", "क्षेत्रफल वर्ग फुट में"))}
          {field("latitude", t("Latitude", "अक्षांश"))}
          {field("longitude", t("Longitude", "देशांतर"))}
        </div>
        <Field label={t("Why is it wrong now?", "अभी क्या गलत है?")}>
          {(props) => (
            <textarea
              {...props}
              required
              minLength={10}
              maxLength={1000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
        </Field>
        <Problem error={error} lang={lang} />
        <button
          type="submit"
          className={`${ui.button} ${ui.quiet}`}
          disabled={busy || !changed.length || wrong.length > 0}
        >
          {t("Ask for the correction", "सुधार माँगें")}
        </button>
        <p role="status">{sent && t("Sent. We tell you the decision.", "भेज दिया। फ़ैसला हम बताएँगे।")}</p>
      </form>
    </details>
  );
}

export function OpeningNotice({ lang, state }: { lang: Language; state: string }) {
  const t = pick(lang);
  const [asked, setAsked] = useState(false);
  const { busy, error, run } = useAction();
  if (asked) return <p role="status">{t("We tell you when it opens.", "खुलने पर हम आपको बताएँगे।")}</p>;
  return (
    <>
      <button
        type="button"
        className={`${ui.button} ${ui.quiet}`}
        disabled={busy}
        onClick={() =>
          run(async () => {
            await api(`/states/${state}/interest`, { method: "POST", body: {} });
            setAsked(true);
          })
        }
      >
        {t("Tell me when this state opens", "यह राज्य खुलने पर मुझे बताएँ")}
      </button>
      <Problem error={error} lang={lang} />
    </>
  );
}
