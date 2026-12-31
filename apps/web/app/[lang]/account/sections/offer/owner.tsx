"use client";

import { useState } from "react";
import { DocumentUpload } from "@/components/document-upload";
import { Badge, Field, Problem, toneOf } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import { day, money } from "@/lib/format";
import type { Language } from "@/lib/site";
import { checkName, pick, statusName } from "@/lib/text";
import { type SellerOffer, why } from "./why";

/** The papers each seller sends for this property. The server refuses any other. */
export const papersFor = (role: string, type: string): string[] =>
  ({
    owner: ["title"],
    representative: type === "pg" ? ["lease"] : ["power_of_attorney", "title"],
    broker: ["owner_consent", "signed_consent"],
    builder: [type === "project" ? "rera_project" : "title"],
  })[role] ?? [];

export function Authority({ lang, offer, reload }: { lang: Language; offer: SellerOffer; reload: () => void }) {
  const t = pick(lang);
  const [notTold, setNotTold] = useState(false);
  const rows = offer.authority.filter((row) => !row.revokedAt);
  // A yes that ends within a month can be asked for again. One of the two ways to give it is enough.
  const soon = Date.now() + 30 * 86_400_000;
  const isYes = (kind: string) => kind === "owner_consent" || kind === "signed_consent";
  const open = papersFor(offer.sellerRole, offer.type).filter(
    (kind) =>
      !rows.some((row) =>
        row.result === "pending"
          ? row.kind === kind
          : row.result === "passed" &&
            (isYes(kind) ? isYes(row.kind) && !(row.expiresAt && Date.parse(row.expiresAt) < soon) : row.kind === kind),
      ),
  );
  return (
    <div className={ui.stack}>
      <h3>{t("Right to offer", "बेचने या देने का अधिकार")}</h3>
      {notTold && (
        <p className={ui.note} role="status">
          {t(
            "Your request is saved, but we could not send the owner a message. Ask them to sign in with this contact and answer.",
            "आपका अनुरोध सहेजा गया है, पर मालिक को संदेश नहीं जा सका। उनसे कहें कि इसी नंबर या ईमेल से साइन इन करके जवाब दें।",
          )}
        </p>
      )}
      {rows.length > 0 && (
        <ul className={ui.items}>
          {rows.map((row) => (
            <li key={row.id}>
              <div className={ui.row}>
                {checkName(lang, row.kind)}{" "}
                <Badge tone={toneOf(row.result)}>
                  {row.result === "expired" ? statusName(lang, "ended") : statusName(lang, row.result)}
                </Badge>
              </div>
              {row.note && <p>{why(lang, row.note)}</p>}
              {row.kind === "owner_consent" && row.priceLowPaise && row.priceHighPaise && row.expiresAt && (
                <p className={ui.help}>
                  {t(
                    `The owner agreed to ${money(row.priceLowPaise, lang, true)} to ${money(row.priceHighPaise, lang, true)}, until ${day(row.expiresAt, lang)}. A price outside this waits for their yes.`,
                    `मालिक ने ${money(row.priceLowPaise, lang, true)} से ${money(row.priceHighPaise, lang, true)} तक की कीमत ${day(row.expiresAt, lang)} तक के लिए मानी है। इससे बाहर की कीमत उनकी हाँ का इंतज़ार करेगी।`,
                  )}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {open.map((kind) =>
        kind === "owner_consent" ? (
          <AskOwner key={kind} lang={lang} id={offer.id} reload={reload} notTold={setNotTold} />
        ) : kind === "signed_consent" ? (
          <details key={kind}>
            <summary>{t("The owner has no phone and no email", "मालिक के पास फ़ोन या ईमेल नहीं है")}</summary>
            <Paper lang={lang} offer={offer} kind={kind} reload={reload} />
          </details>
        ) : (
          <Paper key={kind} lang={lang} offer={offer} kind={kind} reload={reload} />
        ),
      )}
    </div>
  );
}

function Paper({
  lang,
  offer,
  kind,
  reload,
}: {
  lang: Language;
  offer: SellerOffer;
  kind: string;
  reload: () => void;
}) {
  const t = pick(lang);
  const project = kind === "rera_project";
  const [reference, setReference] = useState(offer.details.identity?.reraNumber ?? "");
  const needed = project && !offer.details.noReraReason;
  const [joint, setJoint] = useState(false);
  const owner = kind === "title" && offer.sellerRole === "owner";
  return (
    <>
      {project && (
        <Field
          label={t("Registration number of the project", "प्रोजेक्ट का पंजीकरण नंबर")}
          help={t("Write the number first, then choose the file.", "पहले नंबर लिखें, फिर फ़ाइल चुनें।")}
        >
          {(field) => (
            <input
              {...field}
              className={ui.input}
              maxLength={60}
              autoComplete="off"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
            />
          )}
        </Field>
      )}
      {owner && (
        <label className={ui.tick}>
          <input type="checkbox" checked={joint} onChange={(event) => setJoint(event.target.checked)} />
          <span>
            {t(
              "I own it together with somebody, such as my husband, wife or brother",
              "मैं किसी और के साथ इसका साझा मालिक हूँ, जैसे पति, पत्नी या भाई",
            )}
          </span>
        </label>
      )}
      {(!needed || reference.trim()) && (
        <DocumentUpload
          lang={lang}
          kind={project ? "rera_certificate" : kind}
          label={checkName(lang, kind)}
          help={
            kind === "title"
              ? t(
                  "Registered deed, B-1 or a municipal tax receipt, in the owner’s name.",
                  "मालिक के नाम की रजिस्ट्री, बी-1 या नगर निगम की कर रसीद।",
                )
              : kind === "lease"
                ? t(
                    "The lease of the house, which allows a PG or comes with a letter of the owner that does.",
                    "घर की लीज़, जिसमें पीजी की अनुमति हो, या साथ में मालिक का ऐसा पत्र।",
                  )
                : kind === "signed_consent"
                  ? t(
                      "One file with three things: a letter in which the owner allows you to list this address at this price, signed and dated within the last month, the owner’s identity card with the Aadhaar number masked, and the ownership paper in the same name. It counts for six months at most.",
                      "एक फ़ाइल में तीन चीज़ें: एक पत्र जिसमें मालिक इस पते को इस कीमत पर डालने की अनुमति देता है, जिस पर पिछले एक महीने की तारीख और दस्तख़त हों, मालिक का पहचान पत्र जिसमें आधार नंबर छिपा हो, और उसी नाम का मालिकाना कागज़। यह ज़्यादा से ज़्यादा छह महीने मान्य रहता है।",
                    )
                  : t("A clear copy of every page.", "हर पेज की साफ़ प्रति।")
          }
          onUploaded={async (documentId) => {
            await api(`/offers/${offer.id}/authority`, {
              method: "POST",
              body: {
                kind,
                documentId,
                ...(project && reference.trim() && { reference: reference.trim() }),
                ...(owner && joint && { joint }),
              },
            });
            reload();
          }}
        />
      )}
    </>
  );
}

function AskOwner({
  lang,
  id,
  reload,
  notTold,
}: {
  lang: Language;
  id: string;
  reload: () => void;
  notTold: (value: boolean) => void;
}) {
  const t = pick(lang);
  const [contact, setContact] = useState("");
  const { busy, error, run } = useAction();
  return (
    <form
      className={ui.stack}
      onSubmit={async (event) => {
        event.preventDefault();
        const made = await run(() =>
          api<{ ownerTold: boolean }>(`/offers/${id}/authority`, {
            method: "POST",
            body: { kind: "owner_consent", ownerContact: contact },
          }),
        );
        if (!made) return;
        notTold(!made.ownerTold);
        reload();
      }}
    >
      <Field
        label={t("Owner’s mobile number or email", "मालिक का मोबाइल नंबर या ईमेल")}
        help={t(
          "We ask the owner directly. They can say no, or withdraw later. Their own ownership paper must also pass.",
          "हम सीधे मालिक से पूछते हैं। वे मना कर सकते हैं या बाद में वापस ले सकते हैं। उनका अपना मालिकाना कागज़ भी सही होना चाहिए।",
        )}
        fault={error?.fields.ownerContact}
      >
        {(field) => (
          <input
            {...field}
            className={ui.input}
            required
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={contact}
            onChange={(event) => setContact(event.target.value)}
          />
        )}
      </Field>
      {!error?.fields.ownerContact && <Problem error={error} lang={lang} />}
      <button type="submit" className={`${ui.button} ${ui.quiet}`} disabled={busy}>
        {t("Ask the owner", "मालिक से पूछें")}
      </button>
    </form>
  );
}
