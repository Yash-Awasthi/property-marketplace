"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { DocumentUpload } from "@/components/document-upload";
import { Badge, Choices, Field, Problem, toneOf, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useKept, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { area, day, dayTime, money, parseMoney } from "@/lib/format";
import type { Language } from "@/lib/site";
import { checkName, missingText, pick, reasonText, statusName, typeName } from "@/lib/text";
import type { Me, OwnOffer } from "@/lib/types";
import type { SectionProps } from "../[[...path]]/page";
import { MediaManager } from "./media-manager";
import { Checklist, Correction, OpeningNotice } from "./offer-extras";

export function Offer({ lang, id }: SectionProps) {
  const t = pick(lang);
  const { data: offer, error, reload, setData } = useLoad<OwnOffer>(`/offers/${id}`);
  const me = useLoad<Me>("/me");
  const { busy, error: fault, run } = useAction();
  const waiting = offer?.status === "checking" || offer?.media.some((item) => item.state === "checking");
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(reload, 5000);
    return () => clearInterval(timer);
  }, [waiting, reload]);
  if (!offer) return <Waiting error={error} lang={lang} retry={reload} />;

  const act = (path: string, body: object = {}) =>
    run(async () => {
      await api(`/offers/${id}/${path}`, { method: "POST", body });
      reload();
    });
  const open = ["draft", "checking", "live", "paused"].includes(offer.status);
  const land = offer.type === "plot" || offer.type === "farmland";
  const todo = offer.checks.filter((check) => check.result !== "passed");
  const identity = me.data?.checks.find((check) => check.kind === "identity");
  const registration = { broker: "rera_agent", builder: "business" }[offer.sellerRole];

  return (
    <>
      <div className={`${ui.row} ${ui.between}`}>
        <h1>{typeName(lang, offer.type)}</h1>
        <Badge tone={toneOf(offer.status)}>{statusName(lang, offer.status)}</Badge>
      </div>
      <p className={ui.lead}>
        {offer.typedAddress}, {area(offer.areaSqft, lang)},{" "}
        {offer.intent === "sale" ? t("for sale", "बिक्री के लिए") : t("for rent", "किराए के लिए")}
      </p>
      <Problem error={fault} lang={lang} />
      {fault?.code === "STATE_CLOSED" && <OpeningNotice lang={lang} state={offer.stateCode} />}

      {offer.status === "live" && (
        <div className={`${ui.note} ${ui.good} ${ui.section}`}>
          <p>
            <strong>{t("Everyone can see this offer.", "यह प्रस्ताव सबको दिख रहा है।")}</strong>{" "}
            {t(
              `In the last 30 days: ${offer.last30Days.views} views, ${offer.last30Days.contacts} enquiries.`,
              `पिछले 30 दिन: ${offer.last30Days.views} बार देखा गया, ${offer.last30Days.contacts} पूछताछ।`,
            )}
          </p>
          <div className={ui.row}>
            <a href={`/${lang}/property/${offer.propertyId}`}>{t("Open the public page", "सार्वजनिक पेज खोलें")}</a>
            {offer.availabilityConfirmedAt && (
              <span className={ui.help}>
                {t("Confirmed available", "उपलब्धता की पुष्टि")} {day(offer.availabilityConfirmedAt, lang)}
              </span>
            )}
          </div>
        </div>
      )}
      {offer.status === "paused" && (
        <div className={`${ui.note} ${ui.section}`}>
          <p>
            {t(
              "Hidden, because you have not confirmed that it is still available.",
              "छिपा हुआ है, क्योंकि आपने उपलब्धता की पुष्टि नहीं की।",
            )}
          </p>
        </div>
      )}
      {offer.status === "removed" && <Removed lang={lang} offer={offer} />}

      {["checking", "live", "paused"].includes(offer.status) && (
        <section className={ui.section}>
          <h2>{t("Checks", "जाँचें")}</h2>
          {todo.length === 0 && <p>{t("Every check has passed.", "सभी जाँचें सही रहीं।")}</p>}
          <ul className={ui.items}>
            {offer.checks
              .filter((check) => check.reason !== "not_needed")
              .sort((a, b) => Number(a.result === "passed") - Number(b.result === "passed"))
              .map((check) => (
                <li key={check.kind}>
                  <div className={`${ui.row} ${ui.between}`}>
                    <strong>{checkName(lang, check.kind)}</strong>
                    <Badge tone={toneOf(check.result)}>{statusName(lang, check.result)}</Badge>
                  </div>
                  {check.reason && check.result !== "passed" && <p>{reasonText(lang, check.reason)}</p>}
                </li>
              ))}
          </ul>
        </section>
      )}

      {open && (
        <>
          <Terms key={offer.id} lang={lang} offer={offer} onSaved={setData} />
          <section className={ui.section}>
            <h2>{t("Photos and other media", "फ़ोटो और दूसरी चीज़ें")}</h2>
            <MediaManager lang={lang} offer={offer} reload={reload} land={land} />
          </section>

          <section className={ui.section}>
            <h2>{t("Proof", "सबूत")}</h2>
            <p className={ui.lead}>
              {t(
                "Papers are kept locked. Only you and the reviewer of your case can open them, each opening is recorded, and they are deleted after the check.",
                "कागज़ ताले में रहते हैं। केवल आप और आपका जाँचकर्ता खोल सकते हैं, हर बार दर्ज होता है, और जाँच के बाद मिटा दिए जाते हैं।",
              )}
            </p>
            <Proof
              lang={lang}
              kind="identity"
              paper="identity"
              state={identity?.result}
              help={t(
                "Any government identity card. Aadhaar is not required.",
                "कोई भी सरकारी पहचान पत्र। आधार ज़रूरी नहीं।",
              )}
              onDone={me.reload}
            />
            {registration && (
              <Proof
                lang={lang}
                kind={registration}
                paper={registration === "rera_agent" ? "rera_certificate" : "business_registration"}
                state={me.data?.checks.find((check) => check.kind === registration)?.result}
                help={t("The certificate with its number and end date.", "नंबर और अंतिम तारीख वाला प्रमाण पत्र।")}
                onDone={me.reload}
              />
            )}
            <Authority lang={lang} offer={offer} reload={reload} />
            {land && !offer.checks.some((check) => check.kind === "live_video" && check.result === "passed") && (
              <Appointment
                lang={lang}
                title={checkName(lang, "live_video")}
                label={t("When can you walk the boundary with us on video?", "आप वीडियो पर हमारे साथ सीमा कब चल सकते हैं?")}
                help={t(
                  "Every piece of vacant land needs this once. It takes about 15 minutes.",
                  "हर खाली ज़मीन के लिए यह एक बार ज़रूरी है। लगभग 15 मिनट लगते हैं।",
                )}
                ask={(at) => act("live-video", { at })}
                busy={busy}
              />
            )}
            <Appointment
              lang={lang}
              title={t("Visit by our staff", "हमारे कर्मचारी की विज़िट")}
              label={t("When may our staff see the place?", "हमारे कर्मचारी जगह कब देख सकते हैं?")}
              help={t(
                "Optional and free. Buyers then see dated photos and that the place was confirmed.",
                "वैकल्पिक और मुफ़्त। फिर खरीदार तारीख वाली फ़ोटो और जगह की पुष्टि देखते हैं।",
              )}
              ask={(at) => act("site-visits", { at })}
              busy={busy}
            />
          </section>
          <Checklist lang={lang} offer={offer} reload={reload} />
          {offer.status !== "draft" && <Correction lang={lang} offer={offer} />}
        </>
      )}

      {offer.status === "draft" && (
        <section className={ui.section}>
          <h2>{t("Check and send", "जाँचें और भेजें")}</h2>
          {offer.missing.length > 0 ? (
            <>
              <p>{t("Still missing:", "अभी बाकी:")}</p>
              <ul>
                {offer.missing.map((item) => (
                  <li key={item}>{missingText(lang, item)}</li>
                ))}
              </ul>
            </>
          ) : (
            <p>
              {t(
                "Everything is here. It becomes public by itself when all checks pass.",
                "सब कुछ तैयार है। सभी जाँचें सही होने पर यह अपने आप दिखने लगेगा।",
              )}
            </p>
          )}
          <button
            type="button"
            className={ui.button}
            disabled={busy || offer.missing.length > 0}
            onClick={() => act("submit")}
          >
            {t("Send for checks", "जाँच के लिए भेजें")}
          </button>
        </section>
      )}

      {offer.status !== "draft" && offer.status !== "removed" && (
        <section className={ui.section}>
          <h2>{t("Is it still available?", "क्या यह अभी उपलब्ध है?")}</h2>
          <div className={ui.row}>
            {(offer.status === "live" || offer.status === "paused") && (
              <button type="button" className={ui.button} disabled={busy} onClick={() => act("confirm-availability")}>
                {t("Yes, still available", "हाँ, अभी उपलब्ध है")}
              </button>
            )}
            {open && (
              <>
                <button
                  type="button"
                  className={`${ui.button} ${ui.quiet}`}
                  disabled={busy}
                  onClick={() =>
                    confirm(
                      t("Close this offer? You can open it again later.", "यह प्रस्ताव बंद करें? बाद में फिर खोल सकते हैं।"),
                    ) && act("close", { reason: offer.intent === "sale" ? "sold" : "let" })
                  }
                >
                  {offer.intent === "sale" ? t("It is sold", "बिक गई") : t("It is let", "किराए पर दे दी")}
                </button>
                <button
                  type="button"
                  className={`${ui.button} ${ui.danger}`}
                  disabled={busy}
                  onClick={() =>
                    confirm(t("Withdraw this offer?", "यह प्रस्ताव वापस लें?")) && act("close", { reason: "withdrawn" })
                  }
                >
                  {t("Withdraw", "वापस लें")}
                </button>
              </>
            )}
            {(offer.status === "closed" || offer.status === "expired") && (
              <button type="button" className={ui.button} disabled={busy} onClick={() => act("reopen")}>
                {t("Open it again", "फिर खोलें")}
              </button>
            )}
          </div>
        </section>
      )}
    </>
  );
}

const typed = (paise: number | null) => (paise === null ? "" : (paise / 100).toLocaleString("en-IN"));

function Terms({ lang, offer, onSaved }: { lang: Language; offer: OwnOffer; onSaved: (offer: OwnOffer) => void }) {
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

function Proof({
  lang,
  kind,
  paper,
  state,
  help,
  onDone,
}: {
  lang: Language;
  kind: string;
  paper: string;
  state?: string;
  help: string;
  onDone: () => void;
}) {
  const t = pick(lang);
  return (
    <div className={ui.stack}>
      <div className={ui.row}>
        <h3>{checkName(lang, kind)}</h3>
        {state && <Badge tone={toneOf(state)}>{statusName(lang, state)}</Badge>}
      </div>
      {state !== "passed" && (
        <DocumentUpload
          lang={lang}
          kind={paper}
          label={state === "pending" ? t("Send a different file", "दूसरी फ़ाइल भेजें") : t("Choose a file", "फ़ाइल चुनें")}
          help={help}
          onUploaded={async (documentId) => {
            await api("/me/verifications", { method: "POST", body: { kind, documentId } });
            onDone();
          }}
        />
      )}
    </div>
  );
}

function Authority({ lang, offer, reload }: { lang: Language; offer: OwnOffer; reload: () => void }) {
  const t = pick(lang);
  const [contact, setContact] = useState("");
  const [notTold, setNotTold] = useState(false);
  const { busy, error, run } = useAction();
  const kind = { owner: "title", builder: "rera_project", representative: "power_of_attorney" }[offer.sellerRole];
  const valid = offer.authority.filter((row) => !row.revokedAt);
  const add = (documentId: string) =>
    api(`/offers/${offer.id}/authority`, { method: "POST", body: { kind, documentId } }).then(reload);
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
      {valid.length > 0 && (
        <ul className={ui.items}>
          {valid.map((row) => (
            <li key={row.id}>
              <div className={ui.row}>
                {checkName(lang, row.kind)} <Badge tone={toneOf(row.result)}>{statusName(lang, row.result)}</Badge>
              </div>
              {row.note && <p>{reasonText(lang, row.note)}</p>}
            </li>
          ))}
        </ul>
      )}
      {!valid.some((row) => row.result !== "failed") &&
        (kind ? (
          <DocumentUpload
            lang={lang}
            kind={kind === "rera_project" ? "rera_certificate" : kind}
            label={checkName(lang, kind)}
            help={
              kind === "title"
                ? t(
                    "Registered deed, B-1 or a municipal tax receipt in your name.",
                    "आपके नाम की रजिस्ट्री, बी-1 या नगर निगम की कर रसीद।",
                  )
                : t("A clear copy of every page.", "हर पन्ने की साफ़ प्रति।")
            }
            onUploaded={add}
          />
        ) : (
          <form
            className={ui.stack}
            onSubmit={async (event) => {
              event.preventDefault();
              const made = await run(() =>
                api<{ ownerTold: boolean }>(`/offers/${offer.id}/authority`, {
                  method: "POST",
                  body: { kind: "owner_consent", ownerContact: contact },
                }),
              );
              if (!made) return;
              setNotTold(!made.ownerTold);
              reload();
            }}
          >
            <Field
              label={t("Owner’s mobile number or email", "मालिक का मोबाइल नंबर या ईमेल")}
              help={t(
                "We ask the owner directly. They can say no, or withdraw later.",
                "हम सीधे मालिक से पूछते हैं। वे मना कर सकते हैं या बाद में वापस ले सकते हैं।",
              )}
              fault={error?.fields.ownerContact}
            >
              {(field) => (
                <input
                  {...field}
                  className={ui.input}
                  required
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
        ))}
    </div>
  );
}

function Appointment({
  lang,
  title,
  label,
  help,
  ask,
  busy,
}: {
  lang: Language;
  title: string;
  label: string;
  help: string;
  ask: (at: string) => void;
  busy: boolean;
}) {
  const t = pick(lang);
  const [at, setAt] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  return (
    <form
      className={ui.stack}
      onSubmit={(event) => {
        event.preventDefault();
        const time = new Date(at).toISOString();
        ask(time);
        setAsked(time);
      }}
    >
      <h3>{title}</h3>
      <Field label={label} help={help}>
        {(field) => (
          <input
            {...field}
            className={ui.input}
            type="datetime-local"
            required
            value={at}
            onChange={(event) => setAt(event.target.value)}
          />
        )}
      </Field>
      <button type="submit" className={`${ui.button} ${ui.quiet}`} disabled={busy}>
        {t("Ask for this time", "यह समय माँगें")}
      </button>
      {asked && (
        <p role="status">
          {t("Asked for", "माँगा गया समय")} {dayTime(asked, lang)}
        </p>
      )}
    </form>
  );
}

function Removed({ lang, offer }: { lang: Language; offer: OwnOffer }) {
  const t = pick(lang);
  const [reason, setReason] = useState("");
  const [number, setNumber] = useState<number | null>(null);
  const { busy, error, run } = useAction();
  const send = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      const reply = await run(() =>
        api<{ number: number }>(`/offers/${offer.id}/appeal`, { method: "POST", body: { reason } }),
      );
      if (reply) setNumber(reply.number);
    },
    [offer.id, reason, run],
  );
  return (
    <div className={`${ui.note} ${ui.alarm} ${ui.section}`}>
      <p>
        <strong>{t("Our staff removed this offer.", "हमारे कर्मचारी ने यह प्रस्ताव हटा दिया।")}</strong> {offer.closedReason}
      </p>
      {number ? (
        <p>
          {t("A different reviewer will decide your appeal.", "आपकी अपील पर दूसरा जाँचकर्ता फ़ैसला करेगा।")}{" "}
          <a href={`/${lang}/account/reports/${number}`}>{t(`Follow it: ${number}`, `स्थिति देखें: ${number}`)}</a>
        </p>
      ) : (
        <form className={ui.stack} onSubmit={send}>
          <Field
            label={t("Why should we change this?", "हम इसे क्यों बदलें?")}
            help={t("You can appeal once.", "आप एक बार अपील कर सकते हैं।")}
          >
            {(field) => (
              <textarea
                {...field}
                required
                minLength={10}
                maxLength={2000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </Field>
          <Problem error={error} lang={lang} />
          <button type="submit" className={`${ui.button} ${ui.quiet}`} disabled={busy}>
            {t("Appeal", "अपील करें")}
          </button>
        </form>
      )}
    </div>
  );
}
