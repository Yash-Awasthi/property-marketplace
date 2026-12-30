"use client";

import { useState } from "react";
import { Field } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import { When } from "@/components/when";
import type { Language } from "@/lib/site";
import { checkName, pick, reasonText, roleName } from "@/lib/text";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";
import { ListingFacts, type Summary } from "./listings";
import { Paper, passFailChoices } from "./papers";

export function AuthorityRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const passFail = passFailChoices(t);
  const consent = row.kind === "owner_consent";
  const attorney = row.kind === "power_of_attorney";
  const signed = row.kind === "signed_consent";
  const ends = attorney || signed || row.kind === "lease";
  const [expiresOn, setExpiresOn] = useState("");
  const [joint, setJoint] = useState(Boolean(row.saysJoint));
  const [all, setAll] = useState(false);
  const owners: string[] = row.owners ?? [];
  const { data } = useLoad<{ ownerTitlePassed: boolean | null }>(consent ? `/staff/authority/${row.id}` : null);
  const early = consent && data?.ownerTitlePassed === false;
  // With the paper in hand the whole listing can be decided too, so that it is opened once and not twice.
  const { data: listing } = useLoad<Summary>(`/staff/offers/${row.offerId}/summary`);
  const approval = listing?.checks.find((check) => check.kind === "approval");
  // Photos that nobody can see yet would ask for the approval again, and those made on the spot belong to it.
  const unseen = listing?.checks.some(
    (check) =>
      (check.kind === "media" && check.reason === "processing") ||
      (check.kind === "capture" && check.result !== "passed"),
  );
  const both = approval?.result === "pending" && !early && !unseen;
  return (
    <>
      <h2>{checkName(lang, row.kind)}</h2>
      <Facts
        rows={[
          [t("Seller", "विक्रेता"), [row.seller, roleName(lang, row.sellerRole)]],
          [t("Address", "पता"), row.typedAddress],
          [t("Khasra", "खसरा"), row.details?.identity?.khasra],
          [t("Registration number", "पंजीकरण नंबर"), row.reference],
          [t("Note", "टिप्पणी"), row.note && reasonText(lang, row.note)],
          [t("Proven owners", "सिद्ध मालिक"), owners],
        ]}
      />
      <Paper key={row.documentId} lang={lang} id={row.documentId} refused={done} />
      {signed && (
        <p className={ui.note}>
          {owners.length > 0
            ? t(
                "A proven owner has an account here, so the broker must ask them. This letter cannot pass.",
                "सिद्ध मालिक का यहाँ खाता है, इसलिए ब्रोकर को उनसे पूछना होगा। यह पत्र सही नहीं हो सकता।",
              )
            : t(
                "Compare the name on the letter, the identity card and the ownership paper, and the address and price with the listing.",
                "पत्र, पहचान पत्र और मालिकाना कागज़ का नाम मिलाएँ, और पता व कीमत लिस्टिंग से।",
              )}
        </p>
      )}
      {listing && (both || signed) && <ListingFacts lang={lang} data={listing} />}
      {early && (
        <p className={`${ui.note} ${ui.alarm}`}>
          {t(
            "The owner’s own ownership papers have not passed, so this consent cannot pass yet.",
            "मालिक के अपने मालिकाना कागज़ सही नहीं हुए हैं, इसलिए यह सहमति अभी सही नहीं हो सकती।",
          )}
        </p>
      )}
      {(ends || row.kind === "title") && (
        <Field
          label={t("Ends on", "अंतिम तारीख")}
          help={
            attorney
              ? t("The last day of the power of attorney", "मुख्तारनामे का आखिरी दिन")
              : signed
                ? t(
                    "The last day the letter names, or six months from today. It never counts longer than that",
                    "पत्र में लिखा आखिरी दिन, या आज से छह महीने। यह इससे ज़्यादा समय मान्य नहीं रहता",
                  )
                : ends
                  ? t("The last day of the lease", "पट्टे का आखिरी दिन")
                  : t("Only if the paper names an end, as a lease does", "केवल तब, जब कागज़ में अंतिम तारीख हो, जैसे पट्टे में")
          }
        >
          {(field) => (
            <When
              lang={lang}
              {...field}
              className={ui.input}
              type="date"
              value={expiresOn}
              onChange={(event) => setExpiresOn(event.target.value)}
            />
          )}
        </Field>
      )}
      {row.kind === "title" && (owners.length > 0 || row.saysJoint) && (
        <label className={ui.tick}>
          <input type="checkbox" checked={joint} onChange={(event) => setJoint(event.target.checked)} />
          <span>
            {t(
              "The paper names this person together with another owner. Without this mark a second owner freezes the property.",
              "कागज़ में इस व्यक्ति का नाम दूसरे मालिक के साथ है। यह निशान न होने पर दूसरा मालिक संपत्ति को रोक देता है।",
            )}
          </span>
        </label>
      )}
      {row.sameWaiting > 0 && !signed && (
        <label className={ui.tick}>
          <input type="checkbox" checked={all} onChange={(event) => setAll(event.target.checked)} />
          <span>
            {t(
              `The same paper was sent for ${row.sameWaiting} more. It names them all, so decide them together.`,
              `यही कागज़ ${row.sameWaiting} और प्रस्तावों के लिए भेजा गया है। इसमें सबका नाम है, इसलिए सब पर साथ फ़ैसला करें।`,
            )}
          </span>
        </label>
      )}
      <Decide
        lang={lang}
        path={`/staff/authority/${row.id}/decision`}
        done={done}
        choices={[
          ...(both
            ? [
                {
                  label: t("Pass and approve the listing", "सही है, और प्रस्ताव मंज़ूर"),
                  body: { result: "passed", approve: true, mark: approval.mark },
                },
              ]
            : []),
          ...passFail,
        ].map((choice) => {
          const passing = choice.body.result === "passed";
          return {
            ...choice,
            disabled: passing && (early || (ends && !expiresOn) || (signed && owners.length > 0)),
            body: {
              ...choice.body,
              ...(row.documentId && { documentId: row.documentId }),
              ...(all && { all }),
              ...(passing && expiresOn && { expiresOn }),
              ...(passing && row.kind === "title" && joint && { joint }),
            },
          };
        })}
      />
    </>
  );
}
