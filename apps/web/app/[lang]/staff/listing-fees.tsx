"use client";

import { type FormEvent, useState } from "react";
import { Badge, Field, Problem, Waiting } from "@/components/forms";
import { PlaceInput } from "@/components/place-input";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { When } from "@/components/when";
import { api } from "@/lib/api";
import { day, money, parseMoney } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import type { Locality } from "@/lib/types";
import { type Prices, priceDays } from "../listing-prices/view";
import { Decide } from "./decide";

const TYPES = ["home", "flat", "building", "commercial_unit", "plot", "farmland", "project", "pg"];
/** The price for many listings from the plan. */
const START = [
  ["1", "199"],
  ["2", "125"],
  ["6", "115"],
  ["21", "110"],
  ["51", "100"],
] as const;

interface Reply {
  start: string | null;
  canBegin: boolean;
  noticeDays: number;
  lowestPaise: number;
  items: Prices["items"];
  picks: { id: string; reason: string; endsAt: string; propertyId: string; typedAddress: string }[];
}

/** Prices of places, the day on which the fee begins, and the picks above the results. */
export function ListingFees({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<Reply>("/staff/listing-prices");
  const [from, setFrom] = useState("");
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const earliest = new Date(Date.now() + (data.noticeDays + 1) * 86_400_000).toISOString().slice(0, 10);
  return (
    <>
      <section className={ui.section}>
        <div className={ui.row}>
          <h2>{t("The fee for listings", "लिस्टिंग की फ़ीस")}</h2>
          <Badge tone={data.start ? "good" : undefined}>
            {data.start ? t(`From ${day(data.start, lang)}`, `${day(data.start, lang)} से`) : t("Off", "बंद")}
          </Badge>
        </div>
        {!data.canBegin && !data.start && (
          <p className={ui.note}>
            {t(
              "It cannot begin before a payment company is connected and payments are switched on.",
              "भुगतान कंपनी जुड़ने और भुगतान चालू होने से पहले यह शुरू नहीं हो सकती।",
            )}
          </p>
        )}
        {data.start ? (
          <>
            <p>
              {t(
                "When it is switched off, nobody is asked for money any more, and hidden listings come back within an hour.",
                "बंद करने पर किसी से पैसे नहीं माँगे जाते, और छिपी लिस्टिंग एक घंटे में लौट आती हैं।",
              )}
            </p>
            <Decide
              lang={lang}
              path="/staff/listing-fee"
              method="PUT"
              done={reload}
              choices={[{ label: t("Switch off", "बंद करें"), body: { startsAt: null }, danger: true }]}
            />
          </>
        ) : (
          data.canBegin && (
            <>
              <Field
                label={t("First day", "पहला दिन")}
                help={t(
                  `At least ${data.noticeDays} days from now. Every seller is told at once.`,
                  `आज से कम से कम ${data.noticeDays} दिन बाद। हर विक्रेता को तुरंत बताया जाता है।`,
                )}
              >
                {(field) => (
                  <When
                    lang={lang}
                    {...field}
                    className={ui.input}
                    type="date"
                    min={earliest}
                    value={from}
                    onChange={(event) => setFrom(event.target.value)}
                  />
                )}
              </Field>
              <Decide
                lang={lang}
                path="/staff/listing-fee"
                method="PUT"
                done={reload}
                choices={[
                  {
                    label: t("Begin on this day", "इस दिन से शुरू करें"),
                    body: { startsAt: `${from}T00:00:00+05:30` },
                    disabled: !from || !data.items.length,
                    danger: true,
                  },
                ]}
              />
            </>
          )
        )}
      </section>

      <section className={ui.section}>
        <h2>{t("Prices", "कीमतें")}</h2>
        <p>
          {t(
            "Where no price fits, listing is free. The most exact one holds.",
            "जहाँ कोई कीमत लागू नहीं, वहाँ लिस्टिंग मुफ़्त है। सबसे सटीक कीमत लागू होती है।",
          )}{" "}
          {data.start &&
            t(
              `What can cost somebody more holds after ${data.noticeDays} days, and the sellers of such listings are told at once. A lower price holds at once.`,
              `जिससे किसी का खर्च बढ़ सकता है वह ${data.noticeDays} दिन बाद लागू होता है, और ऐसी लिस्टिंग के विक्रेताओं को तुरंत बताया जाता है। कम कीमत तुरंत लागू होती है।`,
            )}
        </p>
        <ul className={ui.items}>
          {data.items.map((item) => (
            <li key={item.id}>
              <strong>
                {[
                  item.cityEn ?? t("Everywhere", "हर जगह"),
                  item.type && typeName(lang, item.type),
                  item.intent && (item.intent === "sale" ? t("sale", "बिक्री") : t("rent", "किराया")),
                  item.fromPaise > 0 && t(`from ${money(item.fromPaise, lang)}`, `${money(item.fromPaise, lang)} से`),
                  item.toPaise !== null && t(`below ${money(item.toPaise, lang)}`, `${money(item.toPaise, lang)} से कम`),
                  priceDays(lang, item),
                ]
                  .filter(Boolean)
                  .join(", ")}
              </strong>
              <p>
                {item.tiers.map((tier) => `${tier.from}: ${money(tier.paise, lang)}`).join("; ")};{" "}
                {t("sponsored", "प्रायोजित")} +{money(item.sponsoredPaise, lang)}
              </p>
              {!item.activeTo && (
                <Decide
                  lang={lang}
                  path={`/staff/listing-prices/${item.id}/end`}
                  done={reload}
                  choices={[
                    {
                      label: item.later ? t("Call it off", "रद्द करें") : t("End this price", "यह कीमत हटाएँ"),
                      body: {},
                      danger: true,
                    },
                  ]}
                />
              )}
            </li>
          ))}
        </ul>
        <NewPrice lang={lang} done={reload} />
      </section>
      <Picks lang={lang} picks={data.picks} done={reload} />
    </>
  );
}

function NewPrice({ lang, done }: { lang: Language; done: () => void }) {
  const t = pick(lang);
  const empty = { type: "", intent: "", from: "", to: "", sponsored: "100", reason: "" };
  const [form, setForm] = useState(empty);
  const [city, setCity] = useState<Locality | null>(null);
  const [tiers, setTiers] = useState<{ from: string; price: string }[]>(
    START.map(([from, price]) => ({ from, price })),
  );
  const { busy, error, run } = useAction();
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api("/staff/listing-prices", {
        method: "POST",
        body: {
          cityId: city?.id ?? null,
          type: form.type || null,
          intent: form.intent || null,
          fromPaise: form.from.trim() ? parseMoney(form.from) : 0,
          toPaise: form.to.trim() ? parseMoney(form.to) : null,
          tiers: tiers
            .filter((tier) => tier.from.trim())
            .map((tier) => ({
              from: Number(tier.from),
              paise: tier.price.trim() === "0" ? 0 : parseMoney(tier.price),
            })),
          sponsoredPaise: form.sponsored.trim() === "0" ? 0 : parseMoney(form.sponsored),
          reason: form.reason,
        },
      });
      setForm(empty);
      setCity(null);
      done();
    });
  };
  const input = (key: keyof typeof form, label: string, more: object = {}) => (
    <Field label={label} fault={error?.fields[key]}>
      {(field) => (
        <input
          {...field}
          {...more}
          className={ui.input}
          value={form[key]}
          onChange={(event) => setForm({ ...form, [key]: event.target.value })}
        />
      )}
    </Field>
  );
  return (
    <form className={ui.stack} onSubmit={save}>
      <h3>{t("New price", "नई कीमत")}</h3>
      <PlaceInput lang={lang} value={city} onChange={setCity} onClear={() => setCity(null)} optional />
      <div className={ui.two}>
        <Field label={t("Kind", "प्रकार")}>
          {(field) => (
            <select {...field} value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })}>
              <option value="">{t("All", "सभी")}</option>
              {TYPES.map((type) => (
                <option key={type} value={type}>
                  {typeName(lang, type)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t("Sale or rent", "बिक्री या किराया")}>
          {(field) => (
            <select
              {...field}
              value={form.intent}
              onChange={(event) => setForm({ ...form, intent: event.target.value })}
            >
              <option value="">{t("Both", "दोनों")}</option>
              <option value="sale">{t("Sale", "बिक्री")}</option>
              <option value="rent">{t("Rent", "किराया")}</option>
            </select>
          )}
        </Field>
        {input("from", t("Price of the property from (₹)", "संपत्ति की कीमत से (₹)"))}
        {input("to", t("Below (₹)", "इससे कम (₹)"))}
      </div>
      <fieldset className={ui.group}>
        <legend>{t("Price of each listing for 30 days (₹)", "हर लिस्टिंग की 30 दिन की कीमत (₹)")}</legend>
        {tiers.map((tier, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the rows have no other name
          <div key={at} className={ui.row}>
            <input
              className={ui.input}
              inputMode="numeric"
              aria-label={t(`Row ${at + 1}, from which number`, `पंक्ति ${at + 1}, किस नंबर से`)}
              value={tier.from}
              onChange={(event) =>
                setTiers(tiers.map((one, i) => (i === at ? { ...one, from: event.target.value } : one)))
              }
            />
            <input
              className={ui.input}
              inputMode="decimal"
              aria-label={t(`Row ${at + 1}, price`, `पंक्ति ${at + 1}, कीमत`)}
              value={tier.price}
              onChange={(event) =>
                setTiers(tiers.map((one, i) => (i === at ? { ...one, price: event.target.value } : one)))
              }
            />
          </div>
        ))}
        <p className={ui.help}>
          {t(
            "0 in the first row alone means free. Empty rows are left out.",
            "सिर्फ़ पहली पंक्ति में 0 का मतलब मुफ़्त। खाली पंक्तियाँ छोड़ दी जाती हैं।",
          )}
        </p>
      </fieldset>
      {input("sponsored", t("Extra for a sponsored one (₹)", "प्रायोजित के लिए और (₹)"), { required: true })}
      {input("reason", t("Reason", "कारण"), { required: true, minLength: 5, maxLength: 500 })}
      <Problem error={error} lang={lang} />
      <button type="submit" className={ui.button} disabled={busy}>
        {t("Save the price", "कीमत सहेजें")}
      </button>
    </form>
  );
}

function Picks({ lang, picks, done }: { lang: Language; picks: Reply["picks"]; done: () => void }) {
  const t = pick(lang);
  const [address, setAddress] = useState("");
  const { busy, error, run } = useAction();
  const propertyId = /[0-9a-f]{8}-[0-9a-f-]{27}/.exec(address)?.[0];
  return (
    <section className={ui.section}>
      <h2>{t("Suggested listings", "सुझाई गई लिस्टिंग")}</h2>
      <p>
        {t(
          "They stand above the results after the sponsored ones, for 30 days. Never pick one for money or anything else that was given.",
          "ये 30 दिन तक प्रायोजित के बाद, नतीजों के ऊपर दिखती हैं। पैसे या किसी और चीज़ के बदले कभी न चुनें।",
        )}
      </p>
      <Problem error={error} lang={lang} />
      <ul className={ui.items}>
        {picks.map((item) => (
          <li key={item.id}>
            <a href={`/${lang}/property/${item.propertyId}`}>{item.typedAddress}</a>
            <p>
              {item.reason}, {t("until", "तक")} {day(item.endsAt, lang)}
            </p>
            <button
              type="button"
              className={`${ui.button} ${ui.quiet}`}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api(`/staff/suggested/${item.id}`, { method: "DELETE" });
                  done();
                })
              }
            >
              {t("Take it down", "हटाएँ")}
              <span className={ui.hidden}> {item.typedAddress}</span>
            </button>
          </li>
        ))}
      </ul>
      <Field label={t("Address of the property page", "संपत्ति पेज का पता")}>
        {(field) => (
          <input {...field} className={ui.input} value={address} onChange={(event) => setAddress(event.target.value)} />
        )}
      </Field>
      <Decide
        lang={lang}
        path="/staff/suggested"
        done={() => {
          setAddress("");
          done();
        }}
        choices={[{ label: t("Suggest it", "सुझाएँ"), body: { propertyId }, disabled: !propertyId }]}
      />
    </section>
  );
}
