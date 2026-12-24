"use client";

import { type FormEvent, useState } from "react";
import { Choices, Field, Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useKept } from "@/components/use";
import { api } from "@/lib/api";
import { money, parseMoney } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { OwnOffer } from "@/lib/types";

const typed = (paise: number | null) => (paise === null ? "" : (paise / 100).toLocaleString("en-IN"));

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
  const [form, setForm, forget] = useKept(`terms:${offer.id}:${offer.version}`, {
    price: typed(offer.pricePaise),
    deposit: typed(offer.depositPaise),
    maintenance: typed(offer.maintenancePaise),
    brokerage: typed(offer.brokeragePaise),
    availableFrom: offer.availableFrom ?? "",
    notice: offer.noticePeriodDays === null ? "" : String(offer.noticePeriodDays),
    description: offer.description,
    tribalLand: offer.tribalLand,
  });
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const set = (key: keyof typeof form, value: string) => {
    setSaved(false);
    setForm((old) => ({ ...old, [key]: value }));
  };
  const amount = (key: "price" | "deposit" | "maintenance" | "brokerage", label: string, help?: string) => {
    const paise = form[key] ? parseMoney(form[key]!) : null;
    return (
      <Field
        label={label}
        help={paise !== null ? money(paise, lang, true) : help}
        fault={form[key] && paise === null ? t("Write an amount, such as 45 lakh", "रकम लिखें, जैसे 45 लाख") : undefined}
      >
        {(field) => (
          <input {...field} className={ui.input} value={form[key]} onChange={(event) => set(key, event.target.value)} />
        )}
      </Field>
    );
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const paise = (text: string) => (text ? parseMoney(text) : null);
    const next = await run(() =>
      api<OwnOffer>(`/offers/${offer.id}`, {
        method: "PATCH",
        headers: { "if-match": `"${offer.version}"` },
        body: {
          pricePaise: paise(form.price),
          brokeragePaise: paise(form.brokerage),
          description: form.description,
          tribalLand: form.tribalLand,
          ...(rent && {
            depositPaise: paise(form.deposit),
            maintenancePaise: paise(form.maintenance),
            availableFrom: form.availableFrom || null,
            noticePeriodDays: form.notice === "" ? null : Number(form.notice),
          }),
        },
      }),
    );
    if (next) {
      forget();
      setSaved(true);
      onSaved(next);
    }
  };
  return (
    <section className={ui.section}>
      <h2>{t("Price and terms", "कीमत और शर्तें")}</h2>
      <form className={ui.stack} onSubmit={save}>
        <div className={ui.two}>
          {amount(
            "price",
            rent ? t("Rent a month", "किराया प्रति माह") : t("Price", "कीमत"),
            t("For example 45 lakh", "जैसे 45 लाख"),
          )}
          {rent &&
            amount(
              "deposit",
              t("Deposit", "जमा राशि"),
              t("At most 3 months’ rent in most towns", "ज़्यादातर शहरों में अधिकतम 3 महीने का किराया"),
            )}
          {rent &&
            amount("maintenance", t("Maintenance a month", "रखरखाव प्रति माह"), t("Write 0 if none", "न हो तो 0 लिखें"))}
          {amount("brokerage", t("Brokerage the buyer pays", "ग्राहक से ब्रोकरेज"), t("Write 0 if none", "न हो तो 0 लिखें"))}
          {rent && (
            <>
              <Field label={t("Available from", "कब से उपलब्ध")}>
                {(field) => (
                  <input
                    {...field}
                    className={ui.input}
                    type="date"
                    value={form.availableFrom}
                    onChange={(event) => set("availableFrom", event.target.value)}
                  />
                )}
              </Field>
              <Field label={t("Notice period in days", "नोटिस के दिन")}>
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
        </div>
        <Field
          label={t("Description", "विवरण")}
          help={t(
            "No phone numbers, links or conditions about religion, caste or region.",
            "फ़ोन नंबर, लिंक या धर्म, जाति, क्षेत्र की शर्त न लिखें।",
          )}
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
        <Problem error={error} lang={lang} />
        <div className={ui.row}>
          <button type="submit" className={ui.button} disabled={busy}>
            {busy ? t("Saving", "सहेजा जा रहा है") : t("Save", "सहेजें")}
          </button>
          <span role="status">{saved && t("Saved.", "सहेजा गया।")}</span>
        </div>
      </form>
    </section>
  );
}
