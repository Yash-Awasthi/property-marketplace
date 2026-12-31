"use client";

import { type FormEvent, useState } from "react";
import { Field, Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { tellName } from "@/lib/passkey";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { Me } from "@/lib/types";
import type { Districts } from "../../../prices/place";

export function Profile({ lang, me }: { lang: Language; me: Me }) {
  const t = pick(lang);
  const [name, setName] = useState(me.name);
  const [from, setFrom] = useState(String(me.quietFrom));
  const [to, setTo] = useState(String(me.quietTo));
  const [notices, setNotices] = useState(me.noticeLanguage ?? me.language);
  const [district, setDistrict] = useState(me.homeDistrictId ?? "");
  const places = useLoad<Districts>("/districts");
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const hours = Array.from({ length: 24 }, (_, hour) => hour);
  const hourName = (hour: number) => `${String(hour).padStart(2, "0")}:00`;
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const body = {
      name,
      language: lang,
      noticeLanguage: notices,
      quietFrom: Number(from),
      quietTo: Number(to),
      homeDistrictId: district || null,
    };
    if (!(await run(() => api("/me", { method: "PATCH", body })))) return;
    setSaved(true);
    if (name.trim() !== me.name) void tellName(name.trim()).catch(() => {});
  };
  return (
    <section className={ui.section}>
      <h2>{t("Profile", "प्रोफ़ाइल")}</h2>
      <form className={ui.stack} onSubmit={save} onChange={() => setSaved(false)}>
        <Field label={t("Name", "नाम")} fault={error?.fields.name}>
          {(field) => (
            <input
              {...field}
              className={ui.input}
              required
              maxLength={80}
              autoComplete="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        <div className={ui.two}>
          <Field label={t("No calls from", "कॉल नहीं, इस समय से")}>
            {(field) => (
              <select {...field} value={from} onChange={(event) => setFrom(event.target.value)}>
                {hours.map((hour) => (
                  <option key={hour} value={hour}>
                    {hourName(hour)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label={t("Until", "इस समय तक")}>
            {(field) => (
              <select {...field} value={to} onChange={(event) => setTo(event.target.value)}>
                {hours.map((hour) => (
                  <option key={hour} value={hour}>
                    {hourName(hour)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        {places.data && (
          <Field
            label={t("Your district", "आपका ज़िला")}
            help={t("“Prices by locality” opens with it.", "“इलाके के हिसाब से कीमत” इसी से खुलता है।")}
          >
            {(field) => (
              <select {...field} value={district} onChange={(event) => setDistrict(event.target.value)}>
                <option value="">{t("Not chosen (Raipur)", "नहीं चुना (रायपुर)")}</option>
                {places.data!.districts.map((one) => (
                  <option key={one.id} value={one.id}>
                    {(lang === "hi" && one.nameHi) || one.nameEn}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label={t("Language of notices", "सूचनाओं की भाषा")}>
          {(field) => (
            <select {...field} value={notices} onChange={(event) => setNotices(event.target.value)}>
              <option value="en" lang="en">
                English
              </option>
              <option value="hi" lang="hi">
                हिन्दी
              </option>
            </select>
          )}
        </Field>
        <Problem error={error} lang={lang} />
        <div className={ui.row}>
          <button type="submit" className={ui.button} disabled={busy}>
            {t("Save", "सहेजें")}
          </button>
          <span role="status">{saved && t("Saved.", "सहेजा गया।")}</span>
        </div>
      </form>
    </section>
  );
}
