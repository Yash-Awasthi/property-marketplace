"use client";

import { type FormEvent, useState } from "react";
import { Field, Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import { money, parseMoney } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, roomName } from "@/lib/text";
import type { OwnOffer } from "@/lib/types";

interface Row {
  id: number;
  sharing: number;
  price: string;
  deposit: string;
  free: string;
}
const MOST = 12;
const rupees = (paise: number) => (paise / 100).toLocaleString("en-IN");

/** The kinds of room of a PG, each with its price for a bed. Free beds change often, so they save alone. */
export function Rooms({
  lang,
  offer,
  onSaved,
}: {
  lang: Language;
  offer: OwnOffer;
  onSaved: (offer: OwnOffer) => void;
}) {
  const t = pick(lang);
  const [rows, setRows] = useState<Row[]>(() =>
    offer.rooms?.length
      ? offer.rooms.map((room, id) => ({
          id,
          sharing: room.sharing,
          price: rupees(room.pricePaise),
          deposit: rupees(room.depositPaise),
          free: String(room.freeBeds),
        }))
      : [{ id: 0, sharing: 2, price: "", deposit: "", free: "" }],
  );
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const set = (at: number, part: Partial<Row>) => {
    setSaved(false);
    setRows((old) => old.map((row, index) => (index === at ? { ...row, ...part } : row)));
  };
  const amount = (text: string, least: number) => {
    const paise = text.trim() ? parseMoney(text) : null;
    return paise === null || paise < least ? null : paise;
  };
  const beds = (text: string) => (/^\d{1,3}$/.test(text) && Number(text) <= 500 ? Number(text) : null);
  const sent = rows.map((row) => ({
    sharing: row.sharing,
    pricePaise: amount(row.price, 100),
    depositPaise: amount(row.deposit, 0),
    freeBeds: beds(row.free),
  }));
  const ready = sent.every((row) => row.pricePaise !== null && row.depositPaise !== null && row.freeBeds !== null);
  const unused = Array.from({ length: MOST }, (_, index) => index + 1).filter(
    (sharing) => !rows.some((row) => row.sharing === sharing),
  );
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const next = await run(() => api<OwnOffer>(`/offers/${offer.id}/rooms`, { method: "PUT", body: { rooms: sent } }));
    if (!next) return;
    setSaved(true);
    onSaved(next);
  };
  return (
    <section className={ui.section} id="rooms">
      <h2>{t("Rooms and prices", "कमरे और कीमतें")}</h2>
      <p className={ui.lead}>
        {t(
          "Write the price of one bed for one month. People see the lowest price that has a free bed. With no free bed the listing is hidden until you change it.",
          "एक बेड की एक महीने की कीमत लिखें। लोगों को वह सबसे कम कीमत दिखती है, जिसमें बेड खाली है। कोई बेड खाली न होने पर लिस्टिंग आपके बदलने तक छिप जाती है।",
        )}
      </p>
      <form className={ui.stack} onSubmit={save}>
        {rows.map((row, at) => (
          <fieldset key={row.id} className={ui.group}>
            <legend>{roomName(lang, row.sharing)}</legend>
            <div className={ui.two}>
              <Field label={t("People in one room", "एक कमरे में लोग")}>
                {(field) => (
                  <select
                    {...field}
                    value={row.sharing}
                    onChange={(event) => set(at, { sharing: Number(event.target.value) })}
                  >
                    {[row.sharing, ...unused]
                      .sort((a, b) => a - b)
                      .map((sharing) => (
                        <option key={sharing} value={sharing}>
                          {sharing}
                        </option>
                      ))}
                  </select>
                )}
              </Field>
              {(["price", "deposit"] as const).map((key) => {
                const paise = amount(row[key], 0);
                return (
                  <Field
                    key={key}
                    label={
                      key === "price"
                        ? t("Price of a bed a month", "एक बेड की कीमत प्रति माह")
                        : t("Deposit for a bed", "एक बेड की जमा राशि")
                    }
                    help={
                      paise !== null
                        ? money(paise, lang, true)
                        : key === "price"
                          ? t("For example 6,000", "जैसे 6,000")
                          : t("Write 0 if none", "न हो तो 0 लिखें")
                    }
                  >
                    {(field) => (
                      <input
                        {...field}
                        className={ui.input}
                        required
                        inputMode="decimal"
                        value={row[key]}
                        onChange={(event) => set(at, { [key]: event.target.value })}
                      />
                    )}
                  </Field>
                );
              })}
              <Field label={t("Free beds now", "अभी खाली बेड")}>
                {(field) => (
                  <input
                    {...field}
                    className={ui.input}
                    type="number"
                    required
                    min={0}
                    max={500}
                    value={row.free}
                    onChange={(event) => set(at, { free: event.target.value })}
                  />
                )}
              </Field>
            </div>
            {rows.length > 1 && (
              <button
                type="button"
                className={`${ui.button} ${ui.quiet}`}
                onClick={() => {
                  setSaved(false);
                  setRows((old) => old.filter((_, index) => index !== at));
                }}
              >
                {t("Remove this kind of room", "इस तरह का कमरा हटाएँ")}
              </button>
            )}
          </fieldset>
        ))}
        <Problem error={error} lang={lang} />
        <div className={ui.row}>
          <button type="submit" className={ui.button} disabled={busy || !ready}>
            {busy ? t("Saving", "सहेजा जा रहा है") : t("Save the rooms", "कमरे सहेजें")}
          </button>
          {unused.length > 0 && (
            <button
              type="button"
              className={`${ui.button} ${ui.quiet}`}
              onClick={() => {
                setSaved(false);
                setRows((old) => [
                  ...old,
                  {
                    id: Math.max(...old.map((row) => row.id)) + 1,
                    sharing: unused[0]!,
                    price: "",
                    deposit: "",
                    free: "",
                  },
                ]);
              }}
            >
              {t("Add a kind of room", "एक और तरह का कमरा जोड़ें")}
            </button>
          )}
          <span role="status">{saved && t("Saved.", "सहेजा गया।")}</span>
        </div>
      </form>
    </section>
  );
}
