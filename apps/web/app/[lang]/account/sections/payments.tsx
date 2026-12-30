"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { Badge, Field, Problem, toneOf, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { useSearchParams } from "@/lib/address";
import { api } from "@/lib/api";
import { day, money } from "@/lib/format";
import type { Language } from "@/lib/site";
import { STATE_NAMES } from "@/lib/states";
import { pick, statusName } from "@/lib/text";
import type { SectionProps } from "../section";
import { useShown } from "./more";

interface Plan {
  id: string;
  name: string;
  taxPaise: number;
  totalPaise: number;
  days: number;
  promises: { checkHours?: number };
  refundTerms: string;
}
interface Subscription {
  id: string;
  termsCopy: Plan;
  startsAt: string;
  endsAt: string;
  cancelledAt: string | null;
  status: string;
  paymentId: string;
}
interface Invoice {
  id: string;
  amountPaise: number;
  status: string;
  invoiceNumber: string | null;
  createdAt: string;
  /** The same order paid again. It goes back by itself. */
  twice?: boolean;
  /** Not paid, and not cancelled since. */
  payable: boolean;
  refunds: { amountPaise: number; status: string; reason: string }[];
}
interface Campaign {
  /** Set on the advert of a local business, which has a tab of its own. */
  businessId: string | null;
  id: string;
  budgetPaise: number;
  spentPaise: number;
  spentTodayPaise: number;
  dailyPaise: number | null;
  views: number;
  contacts: number;
  status: string;
  startsAt: string;
  endsAt: string;
}

/** Shown only while plans or advertising are switched on. */
export function Payments({ lang }: SectionProps) {
  const t = pick(lang);
  const plans = useLoad<{ free: boolean; items: Plan[] }>("/plans");
  const mine = useLoad<{ items: Subscription[] }>("/me/subscriptions");
  const invoices = useLoad<{ items: Invoice[] }>("/me/invoices");
  const features = useLoad<{
    platformFee: boolean;
    advertising: boolean;
    listingFee?: string | null;
    payments?: boolean;
  }>("/features");
  const subscriptions = useShown(lang, mine.data?.items);
  const paid = useShown(lang, invoices.data?.items);
  const { busy, error, run } = useAction();
  const [paying, setPaying] = useState<string | null>(null);
  const back = useSearchParams().get("back");
  const [news, setNews] = useState("");
  const reloadPaid = useRef(() => {});
  useEffect(() => {
    if (!back) return;
    api<{ status: string }>(`/payments/${encodeURIComponent(back)}/refresh`, { method: "POST" })
      .then(({ status }) => {
        setNews(status);
        reloadPaid.current();
      })
      .catch(() => setNews("pending"));
  }, [back]);
  const reload = () => {
    mine.reload();
    invoices.reload();
  };
  const buy = (planId: string) =>
    run(async () => {
      const { payment } = await api<{ payment: { id: string } }>("/subscriptions", {
        method: "POST",
        body: { planId },
      });
      setPaying(payment.id);
      reload();
    });
  const cancel = (id: string) =>
    run(async () => {
      await api(`/subscriptions/${id}`, { method: "DELETE" });
      reload();
    });
  reloadPaid.current = reload;
  if (!plans.data || !mine.data || !invoices.data || !features.data) {
    const failed = plans.error ?? mine.error ?? invoices.error ?? features.error;
    const retry = () => {
      plans.reload();
      features.reload();
      reload();
    };
    return <Waiting error={failed} lang={lang} retry={retry} />;
  }
  // With fees off nothing is offered. What was bought or paid before stays visible.
  const fees = features.data.platformFee || features.data.advertising || features.data.listingFee;
  return (
    <>
      <h1>{t("Plans and payments", "प्लान और भुगतान")}</h1>
      <Problem error={error} lang={lang} />
      {news && (
        <p role="status">
          {news === "paid"
            ? t("Your payment arrived.", "आपका भुगतान मिल गया।")
            : news === "failed"
              ? t("The payment did not go through. Nothing was taken.", "भुगतान नहीं हुआ। कोई पैसा नहीं कटा।")
              : t(
                  "The payment company has not confirmed the payment yet. We go on asking, you need not pay again.",
                  "भुगतान कंपनी ने अभी पुष्टि नहीं की है। हम पूछते रहेंगे, आपको दोबारा भुगतान नहीं करना है।",
                )}
        </p>
      )}
      {!fees && <p className={ui.lead}>{t("There is nothing to pay now.", "अभी कुछ भी भुगतान नहीं करना है।")}</p>}
      {(!plans.data.free || mine.data.items.length > 0) && (
        <section className={ui.section}>
          <h2>{t("Plans", "प्लान")}</h2>
          {!plans.data.free && (
            <p>
              {t(
                "A plan never changes your place in the search or the checks on your offer.",
                "प्लान से खोज में आपकी जगह या प्रस्ताव की जाँच नहीं बदलती।",
              )}{" "}
              {t(
                "If you buy a plan again before it ends, the new days begin after the ones that are left.",
                "प्लान ख़त्म होने से पहले दोबारा लेने पर नए दिन बचे हुए दिनों के बाद शुरू होते हैं।",
              )}
            </p>
          )}
          {!plans.data.free && plans.data.items.length === 0 && (
            <p>{t("No plan is offered now.", "अभी कोई प्लान उपलब्ध नहीं है।")}</p>
          )}
          <ul className={ui.items}>
            {(plans.data.free ? [] : plans.data.items).map((plan) => (
              <li key={plan.id}>
                <h3>{plan.name}</h3>
                <p>
                  {money(plan.totalPaise, lang)} {t("for", "में")} {plan.days}{" "}
                  {t("days, including tax of", "दिन, टैक्स शामिल")} {money(plan.taxPaise, lang)}
                </p>
                {plan.promises.checkHours && (
                  <p>
                    {t(
                      `Checks finished within ${plan.promises.checkHours} hours.`,
                      `जाँच ${plan.promises.checkHours} घंटे में पूरी।`,
                    )}
                  </p>
                )}
                <p className={ui.help}>{plan.refundTerms}</p>
                <button
                  type="button"
                  className={`${ui.button} ${ui.quiet}`}
                  disabled={busy}
                  onClick={() => buy(plan.id)}
                >
                  {t("Choose this plan", "यह प्लान चुनें")}
                </button>
              </li>
            ))}
          </ul>
          {mine.data.items.length === 0 && <p>{t("You have no plan.", "आपका कोई प्लान नहीं है।")}</p>}
          <ul className={ui.items}>
            {subscriptions.shown.map((item) => (
              <li key={item.id}>
                <strong>{item.termsCopy.name}</strong>{" "}
                <Badge tone={toneOf(item.status)}>{statusName(lang, item.status)}</Badge>
                <p>
                  {item.status === "paid"
                    ? `${new Date(item.startsAt) > new Date() ? t(`From ${day(item.startsAt, lang)}. `, `${day(item.startsAt, lang)} से। `) : ""}${t(`Until ${day(item.endsAt, lang)}.`, `${day(item.endsAt, lang)} तक।`)}`
                    : t("It begins when it is paid.", "यह भुगतान होने पर शुरू होगा।")}{" "}
                  {t("It does not renew by itself.", "यह अपने आप नहीं बढ़ता।")}
                </p>
                {item.cancelledAt ? (
                  <p>
                    {t("Cancelled", "रद्द")} {day(item.cancelledAt, lang)}
                  </p>
                ) : (
                  <button
                    type="button"
                    className={`${ui.button} ${ui.danger}`}
                    disabled={busy}
                    onClick={() => cancel(item.id)}
                  >
                    {t("Cancel the plan", "प्लान रद्द करें")}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {subscriptions.more}
        </section>
      )}
      <Campaigns lang={lang} />
      {(fees || invoices.data.items.length > 0) && (
        <section className={ui.section}>
          <h2>{t("Payments", "भुगतान")}</h2>
          {invoices.data.items.length === 0 && <p>{t("No payments.", "कोई भुगतान नहीं।")}</p>}
          <ul className={ui.items}>
            {paid.shown.map((item) => (
              <li key={item.id}>
                {money(item.amountPaise, lang, true)}, {day(item.createdAt, lang)}{" "}
                <Badge tone={toneOf(item.status)}>{statusName(lang, item.status)}</Badge>
                {item.invoiceNumber && (
                  <p>
                    <a href={`/v1/me/invoices/${item.id}/document`} target="_blank" rel="noreferrer">
                      {t("Invoice", "बिल")} {item.invoiceNumber}
                    </a>
                  </p>
                )}
                {item.twice && <p>{t("This order was paid twice.", "इस ऑर्डर का भुगतान दो बार हुआ।")}</p>}
                {item.payable && features.data?.payments && item.id !== paying && (
                  <p>
                    <button type="button" className={ui.button} onClick={() => setPaying(item.id)}>
                      {t("Pay", "भुगतान करें")}
                    </button>
                  </p>
                )}
                {item.payable && features.data?.payments && item.id === paying && <PayForm lang={lang} id={item.id} />}
                {item.refunds.map((refund) => (
                  <p key={refund.reason + refund.amountPaise}>
                    {t("Refund", "वापसी")} {money(refund.amountPaise, lang, true)}: {statusName(lang, refund.status)}
                  </p>
                ))}
              </li>
            ))}
          </ul>
          {paid.more}
        </section>
      )}
    </>
  );
}

/** The invoice needs a name and a state. Then the page of the payment company opens. */
export function PayForm({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const me = useLoad<{ name: string }>("/me");
  const [form, setForm] = useState({ name: "", stateCode: "CG", taxNumber: "" });
  const { busy, error, run } = useAction();
  const send = (event: FormEvent) => {
    event.preventDefault();
    return run(async () => {
      const { url } = await api<{ url: string }>(`/payments/${id}/page`, {
        method: "POST",
        body: {
          name: form.name || me.data?.name,
          stateCode: form.stateCode,
          ...(form.taxNumber.trim() && { taxNumber: form.taxNumber.trim().toUpperCase() }),
        },
      });
      window.location.assign(url);
    });
  };
  return (
    <form className={ui.stack} onSubmit={send}>
      <Problem error={error} lang={lang} />
      <Field label={t("Name on the invoice", "बिल पर नाम")}>
        {(props) => (
          <input
            {...props}
            className={ui.input}
            minLength={2}
            maxLength={120}
            placeholder={me.data?.name}
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
        )}
      </Field>
      <Field label={t("Your state", "आपका राज्य")}>
        {(props) => (
          <select
            {...props}
            value={form.stateCode}
            onChange={(event) => setForm({ ...form, stateCode: event.target.value })}
          >
            {Object.entries(STATE_NAMES).map(([code, [en, hi]]) => (
              <option key={code} value={code}>
                {t(en, hi)}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label={t("GST number, if you have one", "GST नंबर, अगर हो")}>
        {(props) => (
          <input
            {...props}
            className={ui.input}
            maxLength={15}
            pattern="[0-9]{2}[A-Za-z]{5}[0-9]{4}[A-Za-z][A-Za-z0-9][Zz][A-Za-z0-9]"
            value={form.taxNumber}
            onChange={(event) => setForm({ ...form, taxNumber: event.target.value })}
          />
        )}
      </Field>
      <button type="submit" className={ui.button} disabled={busy}>
        {t("Go to the payment page", "भुगतान पेज पर जाएँ")}
      </button>
    </form>
  );
}

function Campaigns({ lang }: { lang: Language }) {
  const t = pick(lang);
  const {
    data,
    error: fault,
    reload,
  } = useLoad<{ open: boolean; items: Campaign[]; viewPaise?: number }>("/campaigns");
  const { busy, error, run } = useAction();
  const own = data?.items.filter((item) => item.businessId === null);
  const adverts = useShown(lang, own);
  if (!data) return fault && <Waiting error={fault} lang={lang} retry={reload} />;
  if (!own?.length) return null;
  const end = (id: string) =>
    run(async () => {
      await api(`/campaigns/${id}`, { method: "PATCH", body: { status: "ended" } });
      reload();
    });
  return (
    <section className={ui.section}>
      <h2>{t("Advertising", "विज्ञापन")}</h2>
      <p>
        {t(
          "Adverts for a property are over. Sponsored places took their part. You can end an old one, and what it did not use goes back to you.",
          "संपत्ति के विज्ञापन अब नहीं चलते। उनकी जगह प्रायोजित जगहें हैं। पुराना विज्ञापन आप समाप्त कर सकते हैं। जो खर्च नहीं हुआ वह आपको वापस मिलता है।",
        )}
      </p>
      <Problem error={error} lang={lang} />
      <ul className={ui.items}>
        {adverts.shown.map((item) => (
          <li key={item.id}>
            <Badge tone={toneOf(item.status)}>{statusName(lang, item.status)}</Badge>{" "}
            {t(
              `${money(item.spentPaise, lang)} used of ${money(item.budgetPaise, lang)}`,
              `${money(item.budgetPaise, lang)} में से ${money(item.spentPaise, lang)} खर्च`,
            )}
            , {day(item.startsAt, lang)} {t("to", "से")} {day(item.endsAt, lang)}
            <p>
              {t(`Seen by ${item.views} people.`, `${item.views} लोगों ने देखा।`)}{" "}
              {t(`Contacted by ${item.contacts}.`, `${item.contacts} ने संपर्क किया।`)}{" "}
              {t(`Today ${money(item.spentTodayPaise, lang, true)}`, `आज ${money(item.spentTodayPaise, lang, true)}`)}
              {item.dailyPaise ? ` / ${money(item.dailyPaise, lang)}` : ""}
            </p>
            <div className={ui.row}>
              {item.status !== "ended" && item.status !== "refused" && (
                <button
                  type="button"
                  className={`${ui.button} ${ui.danger}`}
                  disabled={busy}
                  onClick={() => end(item.id)}
                >
                  {t("End it", "समाप्त करें")}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {adverts.more}
    </section>
  );
}
