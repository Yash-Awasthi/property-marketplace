"use client";

import { useState } from "react";
import { Badge, Field, Problem, toneOf, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day, money, parseMoney, priceRange } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import type { SaleReport } from "@/lib/types";
import type { SectionProps } from "../section";
import { useShown } from "./more";
import { OwnerTitle } from "./offer/owner-title";

interface Request {
  id: string;
  result: string;
  grantedBy: string | null;
  revokedAt: string | null;
  /** The owner's own no, not that of a check. */
  refused: boolean;
  createdAt: string;
  offerId: string;
  propertyId: string;
  intent: string;
  pricePaise: number | null;
  brokeragePaise: number | null;
  priceLowPaise: number | null;
  priceHighPaise: number | null;
  /** A price outside the range, which waits for an answer. */
  askedPricePaise: number | null;
  expiresAt: string | null;
  typedAddress: string;
  broker: string;
  /** Without an answer, or without the owner's own paper, the request ends then. */
  endsAt: string | null;
  title: { result: string; note: string | null } | null;
}

type Question = Pick<SaleReport, "id" | "reason" | "answerBy"> & {
  sellerName: string;
  type: string;
  nameEn: string;
  nameHi: string | null;
};

export function Requests({ lang }: SectionProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Request[] }>("/me/consent-requests");
  const { shown, more } = useShown(lang, data?.items);
  const { busy, error: fault, run } = useAction();
  const refuse = (id: string) =>
    run(async () => {
      await api(`/me/consent-requests/${id}`, { method: "POST", body: { allow: false } });
      reload();
    });
  const answerPrice = (item: Request, allow: boolean) =>
    run(async () => {
      const body = { allow, pricePaise: item.askedPricePaise };
      await api(`/me/consent-requests/${item.id}/price`, { method: "POST", body }).finally(reload);
    });
  const withdraw = (item: Request) =>
    run(async () => {
      await api(`/properties/${item.propertyId}/broker-consents/${item.offerId}`, { method: "DELETE" });
      reload();
    });
  return (
    <>
      <h1>{t("Broker requests", "ब्रोकर के अनुरोध")}</h1>
      <p className={ui.lead}>
        {t(
          "Brokers who want to list your property ask here. Say yes only if you know them. You can change your mind at any time.",
          "जो ब्रोकर आपकी संपत्ति डालना चाहते हैं, वे यहाँ पूछते हैं। तभी हाँ कहें जब आप उन्हें जानते हों। आप कभी भी मन बदल सकते हैं।",
        )}
      </p>
      <SaleQuestions lang={lang} />
      <div className={ui.section}>
        <Problem error={fault} lang={lang} />
        {!data && <Waiting error={error} lang={lang} retry={reload} />}
        {data?.items.length === 0 && <p>{t("No requests.", "कोई अनुरोध नहीं।")}</p>}
        <ul className={ui.items}>
          {shown.map((item) => {
            const open = item.result === "pending" && !item.grantedBy;
            const given = item.grantedBy && !item.revokedAt && item.result !== "failed";
            return (
              <li key={item.id}>
                <div className={`${ui.row} ${ui.between}`}>
                  <strong>{item.broker}</strong>
                  <Badge tone={open ? "wait" : given ? "good" : toneOf("failed")}>
                    {open
                      ? t("Waiting for you", "आपका इंतज़ार")
                      : given
                        ? t("You said yes", "आपने हाँ कहा")
                        : item.revokedAt
                          ? t("You withdrew", "आपने वापस लिया")
                          : item.refused
                            ? t("You said no", "आपने मना किया")
                            : t("Closed", "बंद")}
                  </Badge>
                </div>
                <p>
                  {item.typedAddress}
                  {item.pricePaise && `, ${priceRange(item.pricePaise, item.pricePaise, lang, item.intent === "rent")}`}
                </p>
                {open && (
                  <p>
                    {t("Brokerage the buyer pays:", "ग्राहक से ब्रोकरेज:")}{" "}
                    {item.brokeragePaise === null
                      ? t("not stated", "नहीं बताई")
                      : item.brokeragePaise === 0
                        ? t("none", "कुछ नहीं")
                        : money(item.brokeragePaise, lang, true)}
                  </p>
                )}
                {given && item.priceLowPaise && item.priceHighPaise && item.expiresAt && (
                  <p>
                    {t(
                      `They may ask for ${money(item.priceLowPaise, lang, true)} to ${money(item.priceHighPaise, lang, true)}, until ${day(item.expiresAt, lang)}.`,
                      `वे ${day(item.expiresAt, lang)} तक ${money(item.priceLowPaise, lang, true)} से ${money(item.priceHighPaise, lang, true)} तक की कीमत रख सकते हैं।`,
                    )}
                  </p>
                )}
                {given && item.askedPricePaise && (
                  <div className={ui.note}>
                    <p>
                      {t(
                        `They now want to ask for ${money(item.askedPricePaise, lang, true)}. Do you agree?`,
                        `अब वे ${money(item.askedPricePaise, lang, true)} माँगना चाहते हैं। क्या आप सहमत हैं?`,
                      )}
                    </p>
                    <div className={ui.row}>
                      <button
                        type="button"
                        className={ui.button}
                        disabled={busy}
                        onClick={() => answerPrice(item, true)}
                      >
                        {t("Yes, change the price", "हाँ, कीमत बदलें")}
                      </button>
                      <button
                        type="button"
                        className={`${ui.button} ${ui.quiet}`}
                        disabled={busy}
                        onClick={() => answerPrice(item, false)}
                      >
                        {t("No, keep the old price", "नहीं, पुरानी कीमत रखें")}
                      </button>
                    </div>
                  </div>
                )}
                <p className={ui.help}>
                  {day(item.createdAt, lang)}
                  {open &&
                    item.endsAt &&
                    t(`. Answer by ${day(item.endsAt, lang)}`, `। ${day(item.endsAt, lang)} तक जवाब दें`)}
                </p>
                {given && <OwnerTitle lang={lang} request={item} reload={reload} />}
                {open && <SayYes lang={lang} item={item} busy={busy} refuse={() => refuse(item.id)} reload={reload} />}
                <div className={ui.row}>
                  {given && (
                    <button
                      type="button"
                      data-hold=""
                      className={`${ui.button} ${ui.danger}`}
                      disabled={busy}
                      onClick={() => withdraw(item)}
                    >
                      {t("Withdraw my consent", "मेरी सहमति वापस लें")}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {more}
      </div>
    </>
  );
}

const typed = (paise: number) => (Math.round(paise) / 100).toLocaleString("en-IN");

/** The yes covers a range of prices. A tenth around the price of the broker is filled in. */
function SayYes({
  lang,
  item,
  busy: other,
  refuse,
  reload,
}: {
  lang: Language;
  item: Request;
  busy: boolean;
  refuse: () => void;
  reload: () => void;
}) {
  const t = pick(lang);
  const price = item.pricePaise ?? 0;
  const [low, setLow] = useState(typed(Math.floor((price * 0.9) / 100) * 100));
  const [high, setHigh] = useState(typed(Math.ceil((price * 1.1) / 100) * 100));
  const { busy, error, run } = useAction();
  const amount = (label: string, name: string, value: string, set: (value: string) => void) => {
    const paise = parseMoney(value);
    return (
      <Field
        label={label}
        help={paise === null ? undefined : money(paise, lang, true)}
        fault={paise === null ? t("Write an amount, such as 45 lakh", "रकम लिखें, जैसे 45 लाख") : error?.fields[name]}
      >
        {(field) => (
          <input {...field} className={ui.input} value={value} onChange={(event) => set(event.target.value)} />
        )}
      </Field>
    );
  };
  return (
    <form
      className={ui.stack}
      onSubmit={async (event) => {
        event.preventDefault();
        const range = { lowestPaise: parseMoney(low), highestPaise: parseMoney(high) };
        if (range.lowestPaise === null || range.highestPaise === null) return;
        const body = { allow: true, ...range };
        if (await run(() => api(`/me/consent-requests/${item.id}`, { method: "POST", body }))) reload();
      }}
    >
      <div className={ui.two}>
        {amount(t("Lowest price they may ask", "सबसे कम कीमत"), "lowestPaise", low, setLow)}
        {amount(t("Highest price they may ask", "सबसे ज़्यादा कीमत"), "highestPaise", high, setHigh)}
      </div>
      <p className={ui.help}>
        {t(
          "Your yes lasts six months. For a price outside this range they must ask you again.",
          "आपकी हाँ छह महीने चलती है। इस सीमा से बाहर की कीमत के लिए उन्हें आपसे फिर पूछना होगा।",
        )}
      </p>
      {!error?.fields.lowestPaise && !error?.fields.highestPaise && <Problem error={error} lang={lang} />}
      <div className={ui.row}>
        <button type="submit" className={ui.button} disabled={busy || other}>
          {t("Yes, they may list it", "हाँ, वे डाल सकते हैं")}
        </button>
        <button type="button" className={`${ui.button} ${ui.danger}`} disabled={busy || other} onClick={refuse}>
          {t("No", "नहीं")}
        </button>
      </div>
    </form>
  );
}

/** A broker says the property is sold or let; the owner who agreed to the broker answers. */
function SaleQuestions({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Question[] }>("/me/sale-reports");
  const { shown, more } = useShown(lang, data?.items);
  const [answered, setAnswered] = useState<"yes" | "no" | "waits">();
  const { busy, error: fault, run } = useAction();
  const answer = (id: string, value: "yes" | "no") =>
    run(async () => {
      const said = await api<{ ownersMustConfirm?: boolean }>(`/me/sale-reports/${id}`, {
        method: "POST",
        body: { answer: value },
      });
      setAnswered(said.ownersMustConfirm ? "waits" : value);
      reload();
    });
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  if (!data.items.length && !answered) return null;
  return (
    <section className={ui.section}>
      <h2>{t("Please confirm", "कृपया पुष्टि करें")}</h2>
      <Problem error={fault} lang={lang} />
      {answered && (
        <p role="status">
          {answered === "yes"
            ? t("Thank you. The other offers are closed.", "धन्यवाद। बाकी प्रस्ताव बंद कर दिए गए।")
            : answered === "waits"
              ? t("Thank you. We are asking the other owners too.", "धन्यवाद। हम बाकी मालिकों से भी पूछ रहे हैं।")
              : t("Thank you. Our staff will look into it.", "धन्यवाद। हमारे कर्मचारी इसकी जाँच करेंगे।")}
        </p>
      )}
      <ul className={ui.items}>
        {shown.map((item) => {
          const what = `${typeName(lang, item.type)}, ${(lang === "hi" && item.nameHi) || item.nameEn}`;
          const sold = item.reason === "sold";
          return (
            <li key={item.id}>
              <p>
                <strong>{what}</strong>
              </p>
              <p>
                {sold
                  ? t(
                      `${item.sellerName} says it is sold. Is that right?`,
                      `${item.sellerName} के अनुसार यह बिक गई है। क्या यह सही है?`,
                    )
                  : t(
                      `${item.sellerName} says it is let. Is that right?`,
                      `${item.sellerName} के अनुसार यह किराए पर दे दी गई है। क्या यह सही है?`,
                    )}
              </p>
              <p className={ui.help}>
                {t(
                  `Answer by ${day(item.answerBy, lang)}. Without an answer, the other offers stay open.`,
                  `${day(item.answerBy, lang)} तक जवाब दें। जवाब न मिलने पर बाकी प्रस्ताव खुले रहेंगे।`,
                )}
              </p>
              <div className={ui.row}>
                <button type="button" className={ui.button} disabled={busy} onClick={() => answer(item.id, "yes")}>
                  {sold ? t("Yes, it is sold", "हाँ, बिक गई है") : t("Yes, it is let", "हाँ, किराए पर दे दी है")}
                </button>
                <button
                  type="button"
                  className={`${ui.button} ${ui.danger}`}
                  disabled={busy}
                  onClick={() => answer(item.id, "no")}
                >
                  {t("No, that is wrong", "नहीं, यह गलत है")}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {more}
    </section>
  );
}
