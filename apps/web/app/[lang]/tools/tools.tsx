"use client";

import { type FormEvent, useRef, useState } from "react";
import { Choices, Field, Problem } from "@/components/forms";
import { PlaceInput } from "@/components/place-input";
import ui from "@/components/ui.module.css";
import { ApiError, api } from "@/lib/api";
import { AREA_UNITS, type AreaUnit, buyingCost, convertArea, loan, readNumber } from "@/lib/calculators";
import { money, parseMoney, priceRange } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { Intent, Locality } from "@/lib/types";
import styles from "./tools.module.css";

type Props = { lang: Language };

function Input({
  label,
  help,
  value,
  onChange,
  text,
}: {
  label: string;
  help?: string;
  value: string;
  onChange: (value: string) => void;
  text?: boolean;
}) {
  return (
    <Field label={label} help={help}>
      {(props) => (
        <input
          {...props}
          className={ui.input}
          inputMode={text ? "text" : "decimal"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

// NaN makes the calculators answer null.
const number = (text: string) => readNumber(text) ?? Number.NaN;
const paise = (text: string) => parseMoney(text) ?? Number.NaN;

export function Emi({ lang }: Props) {
  const t = pick(lang);
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState("");
  const [years, setYears] = useState("");
  const result = loan(paise(amount), number(rate), number(years));
  const show = (value: number) => money(value, lang, true);
  return (
    <>
      <div className={ui.two}>
        <Input
          text
          label={t("Loan amount (₹)", "लोन की रकम (₹)")}
          help={t("For example 25 lakh", "जैसे 25 लाख")}
          value={amount}
          onChange={setAmount}
        />
        <Input label={t("Yearly interest (%)", "सालाना ब्याज (%)")} value={rate} onChange={setRate} />
        <Input label={t("Years (1 to 50)", "साल (1 से 50)")} value={years} onChange={setYears} />
      </div>
      <div role="status" className={ui.result}>
        {result ? (
          <>
            <p className={styles.big}>
              {t("Monthly payment:", "मासिक किस्त:")} {show(result.monthly)}
            </p>
            <p>
              {t("Total interest:", "कुल ब्याज:")} {show(result.interest)}
            </p>
          </>
        ) : (
          <p className={ui.help}>{t("Fill all three to see the payment.", "किस्त देखने के लिए तीनों भरें।")}</p>
        )}
      </div>
      {result && (
        <details>
          <summary>{t("Balance year by year", "साल-दर-साल बकाया")}</summary>
          <div className={ui.fit}>
            <table className={ui.table} data-stack="">
              <thead>
                <tr>
                  <th scope="col">{t("Year", "साल")}</th>
                  <th scope="col">{t("Principal", "मूलधन")}</th>
                  <th scope="col">{t("Interest", "ब्याज")}</th>
                  <th scope="col">{t("Balance", "बकाया")}</th>
                </tr>
              </thead>
              <tbody>
                {result.years.map((row) => (
                  <tr key={row.year}>
                    <th scope="row">{t(`Year ${row.year}`, `साल ${row.year}`)}</th>
                    <td data-label={t("Principal", "मूलधन")}>{show(row.principal)}</td>
                    <td data-label={t("Interest", "ब्याज")}>{show(row.interest)}</td>
                    <td data-label={t("Balance", "बकाया")}>{show(row.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </>
  );
}

export function Cost({ lang }: Props) {
  const t = pick(lang);
  const [price, setPrice] = useState("");
  const [stamp, setStamp] = useState("5");
  const [registration, setRegistration] = useState("4");
  const [brokerage, setBrokerage] = useState("0");
  const [other, setOther] = useState("0");
  const result = buyingCost({
    price: paise(price),
    stamp: number(stamp),
    registration: number(registration),
    brokerage: number(brokerage),
    other: paise(other || "0"),
  });
  return (
    <>
      <p className={ui.help}>
        {t(
          "The percentages are estimates for Chhattisgarh. Confirm them at the registrar's office and change them here.",
          "ये प्रतिशत छत्तीसगढ़ के लिए अनुमान हैं। पंजीयक कार्यालय में पक्का करें और यहाँ बदलें।",
        )}
      </p>
      <div className={ui.two}>
        <Input text label={t("Price (₹)", "कीमत (₹)")} value={price} onChange={setPrice} />
        <Input label={t("Stamp duty (%)", "स्टाम्प शुल्क (%)")} value={stamp} onChange={setStamp} />
        <Input label={t("Registration (%)", "पंजीयन शुल्क (%)")} value={registration} onChange={setRegistration} />
        <Input label={t("Brokerage (%)", "दलाली (%)")} value={brokerage} onChange={setBrokerage} />
        <Input text label={t("Other charges (₹)", "अन्य खर्च (₹)")} value={other} onChange={setOther} />
      </div>
      <div role="status" className={ui.result}>
        {result ? (
          <>
            <p className={styles.big}>
              {t("Total:", "कुल:")} {money(result.total, lang, true)}
            </p>
            <p>
              {t("Stamp duty:", "स्टाम्प शुल्क:")} {money(result.stamp, lang, true)}
            </p>
            <p>
              {t("Registration:", "पंजीयन:")} {money(result.registration, lang, true)}
            </p>
            <p>
              {t("Brokerage:", "दलाली:")} {money(result.brokerage, lang, true)}
            </p>
          </>
        ) : (
          <p className={ui.help}>{t("Enter a price, and check the other boxes.", "कीमत लिखें और बाकी खाने जाँचें।")}</p>
        )}
      </div>
    </>
  );
}

export function Area({ lang }: Props) {
  const t = pick(lang);
  const [value, setValue] = useState("");
  const [from, setFrom] = useState<AreaUnit>("sqft");
  const names: Record<AreaUnit, string> = {
    sqft: t("Square feet", "वर्ग फुट"),
    sqm: t("Square metres", "वर्ग मीटर"),
    sqyd: t("Square yards", "वर्ग गज"),
    decimal: t("Decimal", "डिसमिल"),
    acre: t("Acre", "एकड़"),
    hectare: t("Hectare", "हेक्टेयर"),
  };
  const units = Object.keys(AREA_UNITS) as AreaUnit[];
  const typed = number(value);
  return (
    <>
      <p className={ui.help}>
        {t(
          "Bigha and katha differ from place to place, so they are left out.",
          "बीघा और कट्ठा हर जगह अलग होते हैं, इसलिए यहाँ नहीं हैं।",
        )}
      </p>
      <div className={ui.two}>
        <Input label={t("Area", "क्षेत्रफल")} value={value} onChange={setValue} />
        <Field label={t("Unit", "इकाई")}>
          {(props) => (
            <select {...props} value={from} onChange={(event) => setFrom(event.target.value as AreaUnit)}>
              {units.map((unit) => (
                <option key={unit} value={unit}>
                  {names[unit]}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <div role="status" className={ui.result}>
        {convertArea(typed, from, from) === null ? (
          <p className={ui.help}>{t("Enter an area.", "क्षेत्रफल लिखें।")}</p>
        ) : (
          units
            .filter((unit) => unit !== from)
            .map((unit) => (
              <p key={unit}>
                {names[unit]}: {convertArea(typed, from, unit)?.toLocaleString("en-IN", { maximumFractionDigits: 4 })}
              </p>
            ))
        )}
      </div>
    </>
  );
}

interface Estimate {
  low: number | null;
  middle: number | null;
  high: number | null;
  records: number;
  /** Fewer than this give no range. */
  least: number;
}

export function Value({ lang }: Props) {
  const t = pick(lang);
  const [place, setPlace] = useState<Locality | null>(null);
  const [type, setType] = useState("home");
  const [size, setSize] = useState("");
  const [intent, setIntent] = useState<Intent>("sale");
  const [reply, setReply] = useState<(Estimate & { rent: boolean }) | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const asked = useRef(0);

  // A changed question drops the old answer, including one still on its way.
  const change = () => {
    asked.current++;
    setReply(null);
    setError(null);
    setBusy(false);
    setMissing(false);
  };

  const ask = async (event: FormEvent) => {
    event.preventDefault();
    change();
    const sqft = readNumber(size);
    if (!place || !sqft) return setMissing(true);
    const turn = asked.current;
    setBusy(true);
    const query = new URLSearchParams({ locality: place.id, type, intent, area: String(sqft) });
    try {
      const got = await api<Estimate>(`/estimate?${query}`);
      if (turn === asked.current) setReply({ ...got, rent: intent === "rent" });
    } catch (caught) {
      if (turn === asked.current && caught instanceof ApiError) setError(caught);
    }
    if (turn === asked.current) setBusy(false);
  };

  return (
    <form className={ui.stack} onSubmit={ask} noValidate>
      <PlaceInput
        lang={lang}
        value={place}
        onChange={(next) => {
          change();
          setPlace(next);
        }}
        onClear={() => {
          change();
          setPlace(null);
        }}
      />
      <div className={ui.two}>
        <Field label={t("Type", "प्रकार")}>
          {(props) => (
            <select
              {...props}
              value={type}
              onChange={(event) => {
                change();
                setType(event.target.value);
              }}
            >
              <option value="home">{t("House", "मकान")}</option>
              <option value="flat">{t("Flat", "फ़्लैट")}</option>
              <option value="building">{t("Building", "इमारत")}</option>
              <option value="commercial_unit">{t("Shop or office", "दुकान या दफ़्तर")}</option>
              <option value="plot">{t("Plot", "प्लॉट")}</option>
              <option value="farmland">{t("Farmland", "खेती की ज़मीन")}</option>
            </select>
          )}
        </Field>
        <Input
          label={t("Area (square feet)", "क्षेत्रफल (वर्ग फुट)")}
          value={size}
          onChange={(next) => {
            change();
            setSize(next);
          }}
        />
      </div>
      <Choices
        label={t("Sale or rent", "बिक्री या किराया")}
        value={intent}
        options={[
          ["sale", t("Sale", "बिक्री")],
          ["rent", t("Rent", "किराया")],
        ]}
        onChange={(next) => {
          change();
          setIntent(next);
        }}
      />
      <button type="submit" className={ui.button} disabled={busy}>
        {t("See asking prices", "माँगी जा रही कीमतें देखें")}
      </button>
      <Problem error={error} lang={lang} />
      <div role="status" className={ui.result}>
        {missing && <p className={ui.fault}>{t("Choose a place and enter the area.", "जगह चुनें और क्षेत्रफल लिखें।")}</p>}
        {busy && <p className={ui.waiting}>{t("Looking...", "देख रहे हैं...")}</p>}
        {reply &&
          (reply.low === null || reply.high === null || reply.middle === null ? (
            <p>
              {t(
                `Too few properties to give a range: ${reply.records} found, at least ${reply.least} are needed.`,
                `सीमा बताने के लिए संपत्तियाँ बहुत कम हैं: ${reply.records} मिले, कम से कम ${reply.least} चाहिए।`,
              )}
            </p>
          ) : (
            <>
              <p className={styles.big}>{priceRange(reply.low, reply.high, lang, reply.rent)}</p>
              <p>
                {t("Middle:", "बीच की कीमत:")} {priceRange(reply.middle, reply.middle, lang, reply.rent)}
              </p>
              <p>
                {t(
                  `From ${reply.records} properties: their asking prices per square foot, for your ${size} square feet. This is not a valuation.`,
                  `${reply.records} संपत्तियों के आधार पर: उनकी प्रति वर्ग फुट माँगी जा रही कीमतें, आपके ${size} वर्ग फुट के लिए। यह मूल्यांकन नहीं है।`,
                )}
              </p>
            </>
          ))}
      </div>
    </form>
  );
}
