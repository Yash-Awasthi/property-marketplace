"use client";

import { type FormEvent, useId, useState } from "react";
import { Choices, Field, Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useKept } from "@/components/use";
import { When } from "@/components/when";
import { api } from "@/lib/api";
import { isBusiness } from "@/lib/commercial";
import { type Edits, withEdits } from "@/lib/edits";
import { money, parseMoney } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { OwnOffer } from "@/lib/types";

const typed = (paise: number | null) => (paise === null ? "" : (paise / 100).toLocaleString("en-IN"));

const QUESTIONS = ["allAgree", "ownerDied", "loan", "courtCase"] as const;

type Amount = "price" | "deposit" | "maintenance" | "brokerage";

export function Terms({
  lang,
  offer,
  onSaved,
}: {
  lang: Language;
  offer: OwnOffer;
  onSaved: (offer: OwnOffer) => void;
}) {
  const t = pick(lang);
  const rent = offer.intent === "rent";
  const business = rent && isBusiness(offer.type);
  const broker = offer.sellerRole === "broker";
  // Its price and deposit are those of its rooms.
  const pg = offer.type === "pg";
  const asks = !rent && offer.type !== "project";
  const waits = offer.authority.find((row) => row.askedPricePaise && !row.revokedAt)?.askedPricePaise;
  const stored = {
    price: typed(offer.pricePaise),
    deposit: typed(offer.depositPaise),
    maintenance: typed(offer.maintenancePaise),
    brokerage: typed(offer.brokeragePaise),
    availableFrom: offer.availableFrom ?? "",
    notice: offer.noticePeriodDays === null ? "" : String(offer.noticePeriodDays),
    lockIn: offer.lockInMonths === null ? "" : String(offer.lockInMonths),
    increase: offer.yearlyIncreasePercent === null ? "" : String(offer.yearlyIncreasePercent),
    description: offer.description,
    tribalLand: offer.tribalLand,
    allAgree: offer.ownership?.allAgree ?? null,
    ownerDied: offer.ownership?.ownerDied ?? null,
    loan: offer.ownership?.loan ?? null,
    courtCase: offer.ownership?.courtCase ?? null,
  };
  // A new version of the offer takes away only what was typed over a term that it changed.
  const [edits, setEdits] = useKept<Edits>(`terms:${offer.id}`, {});
  const form = withEdits(stored, edits);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const asked = useId();
  const set = (key: keyof typeof form, value: string) => {
    setSaved(false);
    setEdits((old) => ({ ...old, [key]: { from: stored[key], to: value } }));
  };
  const names: Record<Amount, string> = {
    price: rent ? t("Rent a month", "किराया प्रति माह") : t("Price", "कीमत"),
    deposit: t("Deposit", "जमा राशि"),
    maintenance: t("Maintenance a month", "रखरखाव प्रति माह"),
    brokerage: t("Brokerage the buyer pays", "ग्राहक से ब्रोकरेज"),
  };
  // Once sent for checks, a compulsory term can be changed but not cleared.
  const needed = offer.status !== "draft";
  const give = t("Give this term. It cannot be empty now.", "यह शर्त भरें। अब इसे खाली नहीं छोड़ सकते।");
  const amountFault = (key: Amount) => {
    const text = form[key].trim();
    if (!text) return needed ? give : undefined;
    const paise = parseMoney(text);
    if (paise === null) return t("Write an amount, such as 45 lakh", "रकम लिखें, जैसे 45 लाख");
    return key === "price" && paise < 100 ? t("At least ₹1", "कम से कम ₹1") : undefined;
  };
  const notice = Number(form.notice);
  const between = (text: string, most: number) => Number(text) >= 0 && Number(text) <= most;
  const number = (text: string) => (text === "" ? null : Number(text));
  const answered = asks ? QUESTIONS.filter((key) => form[key]).length : 0;
  const faults = {
    ownership:
      answered > 0 && answered < QUESTIONS.length ? t("Answer all four questions", "चारों सवालों के जवाब दें") : undefined,
    price: pg ? undefined : amountFault("price"),
    deposit: rent && !pg ? amountFault("deposit") : undefined,
    maintenance: rent && !pg ? amountFault("maintenance") : undefined,
    brokerage: broker ? amountFault("brokerage") : undefined,
    availableFrom: rent && needed && !form.availableFrom ? give : undefined,
    notice: !rent
      ? undefined
      : form.notice === ""
        ? needed
          ? give
          : undefined
        : Number.isInteger(notice) && notice >= 0 && notice <= 365
          ? undefined
          : t("A whole number from 0 to 365", "0 से 365 तक की पूरी संख्या"),
    lockIn:
      !business || form.lockIn === "" || (Number.isInteger(Number(form.lockIn)) && between(form.lockIn, 600))
        ? undefined
        : t("A whole number from 0 to 600", "0 से 600 तक की पूरी संख्या"),
    increase:
      !business || form.increase === "" || between(form.increase, 100)
        ? undefined
        : t("A number from 0 to 100", "0 से 100 तक की संख्या"),
  };
  const labels = {
    ...names,
    ownership: t("Ownership", "मालिकाना"),
    availableFrom: t("Available from", "कब से उपलब्ध"),
    notice: t("Notice period", "नोटिस"),
    lockIn: t("Lock-in period in months", "लॉक-इन अवधि (महीने)"),
    increase: t("Rent increase each year in %", "हर साल किराया बढ़ोतरी (%)"),
  };
  const wrong = (Object.keys(faults) as (keyof typeof faults)[]).filter((key) => faults[key]);

  const amount = (key: Amount, help?: string) => {
    const paise = form[key] ? parseMoney(form[key]!) : null;
    return (
      <Field
        label={names[key]}
        help={paise !== null ? money(paise, lang, true) : help}
        fault={faults[key] ?? error?.fields[`${key}Paise`]}
      >
        {(field) => (
          <input {...field} className={ui.input} value={form[key]} onChange={(event) => set(key, event.target.value)} />
        )}
      </Field>
    );
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (wrong.length) return;
    const paise = (text: string) => (text.trim() ? parseMoney(text) : null);
    const next = await run(() =>
      api<OwnOffer>(`/offers/${offer.id}`, {
        method: "PATCH",
        headers: { "if-match": `"${offer.version}"` },
        body: {
          ...(!pg && { pricePaise: paise(form.price) }),
          ...(broker && { brokeragePaise: paise(form.brokerage) }),
          description: form.description,
          tribalLand: form.tribalLand,
          ...(answered > 0 && { ownership: Object.fromEntries(QUESTIONS.map((key) => [key, form[key]])) }),
          ...(rent && {
            ...(!pg && { depositPaise: paise(form.deposit), maintenancePaise: paise(form.maintenance) }),
            availableFrom: form.availableFrom || null,
            noticePeriodDays: form.notice === "" ? null : notice,
          }),
          ...(business && { lockInMonths: number(form.lockIn), yearlyIncreasePercent: number(form.increase) }),
        },
      }),
    );
    if (next) {
      setEdits({});
      setSaved(true);
      onSaved(next);
    }
  };
  return (
    <section className={ui.section} id="terms">
      <h2>{pg ? t("Terms and description", "शर्तें और विवरण") : t("Price and terms", "कीमत और शर्तें")}</h2>
      <form className={ui.stack} onSubmit={save} noValidate>
        <div className={ui.two}>
          {!pg && amount("price", t("For example 45 lakh", "जैसे 45 लाख"))}
          {rent &&
            !pg &&
            amount("deposit", t("At most 3 months’ rent in most towns", "ज़्यादातर शहरों में अधिकतम 3 महीने का किराया"))}
          {rent && !pg && amount("maintenance", t("Write 0 if none", "न हो तो 0 लिखें"))}
          {broker &&
            amount(
              "brokerage",
              t(
                "Write 0 if none. Buyers see it before they contact you.",
                "न हो तो 0 लिखें। खरीदार संपर्क से पहले इसे देखते हैं।",
              ),
            )}
          {rent && (
            <>
              <Field label={labels.availableFrom} fault={faults.availableFrom ?? error?.fields.availableFrom}>
                {(field) => (
                  <When
                    lang={lang}
                    {...field}
                    className={ui.input}
                    type="date"
                    value={form.availableFrom}
                    onChange={(event) => set("availableFrom", event.target.value)}
                  />
                )}
              </Field>
              <Field
                label={t("Notice period in days", "नोटिस के दिन")}
                fault={faults.notice ?? error?.fields.noticePeriodDays}
              >
                {(field) => (
                  <input
                    {...field}
                    className={ui.input}
                    type="number"
                    min={0}
                    max={365}
                    value={form.notice}
                    onChange={(event) => set("notice", event.target.value)}
                  />
                )}
              </Field>
            </>
          )}
          {business &&
            (
              [
                ["lockIn", "lockInMonths", 600, 1],
                ["increase", "yearlyIncreasePercent", 100, 0.01],
              ] as const
            ).map(([key, sent, most, step]) => (
              <Field key={key} label={labels[key]} fault={faults[key] ?? error?.fields[sent]}>
                {(field) => (
                  <input
                    {...field}
                    className={ui.input}
                    type="number"
                    min={0}
                    max={most}
                    step={step}
                    value={form[key]}
                    onChange={(event) => set(key, event.target.value)}
                  />
                )}
              </Field>
            ))}
        </div>
        <Field
          label={t("Description", "विवरण")}
          help={t(
            "No phone numbers, links or conditions about religion, caste or region.",
            "फ़ोन नंबर, लिंक या धर्म, जाति, क्षेत्र की शर्त न लिखें।",
          )}
          fault={error?.fields.description}
        >
          {(field) => (
            <textarea
              {...field}
              maxLength={5000}
              value={form.description}
              onChange={(event) => set("description", event.target.value)}
            />
          )}
        </Field>
        <Choices
          label={t("Has a tribal owner ever held this land?", "क्या यह ज़मीन कभी आदिवासी मालिक की थी?")}
          help={t(
            "The law asks this for every type of property. “I do not know” is a fair answer.",
            "कानून हर प्रकार की संपत्ति के लिए यह पूछता है। “पता नहीं” भी सही जवाब है।",
          )}
          value={form.tribalLand}
          options={[
            ["no", t("No", "नहीं")],
            ["yes", t("Yes", "हाँ")],
            ["unknown", t("I do not know", "पता नहीं")],
          ]}
          onChange={(value) => set("tribalLand", value)}
        />
        {asks && (
          // biome-ignore lint/a11y/useSemanticElements: Chrome keeps nothing in place inside a fieldset, so its message would move the questions
          <div role="group" aria-labelledby={asked} className={ui.group}>
            <p id={asked} className={ui.legend}>
              {labels.ownership}
            </p>
            <p className={ui.help}>
              {t(
                "Buyers see these answers with their date, as your own words. A dispute or an answer you do not know is no refusal: our staff look at it first.",
                "खरीदार ये जवाब तारीख के साथ देखते हैं, आपके अपने शब्दों के रूप में। विवाद या “पता नहीं” का मतलब मनाही नहीं है: पहले हमारे कर्मचारी देखते हैं।",
              )}
            </p>
            {(
              [
                ["allAgree", t("Do all owners agree to this sale?", "क्या सभी मालिक इस बिक्री से सहमत हैं?")],
                [
                  "ownerDied",
                  t("Has an owner named on the papers died?", "क्या कागज़ों में दर्ज किसी मालिक की मृत्यु हो चुकी है?"),
                ],
                ["loan", t("Is a loan open on this property?", "क्या इस संपत्ति पर कोई कर्ज़ बाकी है?")],
                [
                  "courtCase",
                  t(
                    "Is there a court case or a dispute about it, also within the family?",
                    "क्या इस पर कोई मुकदमा या विवाद है, परिवार के भीतर भी?",
                  ),
                ],
              ] as const
            ).map(([key, question]) => (
              <Choices
                key={key}
                label={question}
                value={form[key]}
                options={[
                  ["no", t("No", "नहीं")],
                  ["yes", t("Yes", "हाँ")],
                  ["unknown", t("I do not know", "पता नहीं")],
                ]}
                onChange={(value) => set(key, value)}
              />
            ))}
            {(faults.ownership ?? error?.fields.ownership) && (
              <p className={ui.fault}>{faults.ownership ?? error?.fields.ownership}</p>
            )}
          </div>
        )}
        <Problem error={error} lang={lang} />
        {offer.waitingDescription && (
          <div className={ui.note} role="status">
            <p>
              {t(
                "Everyone sees the old description until our staff have read your new one, usually within a day:",
                "जब तक हमारे कर्मचारी आपका नया विवरण नहीं पढ़ लेते, आम तौर पर एक दिन में, सबको पुराना दिखेगा। नया विवरण:",
              )}
            </p>
            <blockquote>{offer.waitingDescription}</blockquote>
          </div>
        )}
        {waits && (
          <p className={ui.note} role="status">
            {t(
              `${money(waits, lang, true)} is outside what the owner agreed to. The old price stays until they say yes.`,
              `${money(waits, lang, true)} मालिक की मानी हुई सीमा से बाहर है। उनकी हाँ तक पुरानी कीमत रहेगी।`,
            )}
          </p>
        )}
        {wrong.length > 0 && (
          <p className={ui.fault} role="status">
            {t("Not saved until you correct:", "इन्हें ठीक किए बिना सहेजा नहीं जाएगा:")}{" "}
            {wrong.map((key) => labels[key]).join(", ")}
          </p>
        )}
        <div className={ui.row}>
          <button type="submit" className={ui.button} disabled={busy || wrong.length > 0}>
            {busy ? t("Saving", "सहेजा जा रहा है") : t("Save", "सहेजें")}
          </button>
          <span role="status">{saved && t("Saved.", "सहेजा गया।")}</span>
        </div>
      </form>
    </section>
  );
}
