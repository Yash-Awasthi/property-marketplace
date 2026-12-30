"use client";

import { useState } from "react";
import { Badge, Problem, toneOf } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { When } from "@/components/when";
import { api } from "@/lib/api";
import { dayTime, fieldTime, typedTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, statusName } from "@/lib/text";
import type { Conversation, Visit } from "@/lib/types";

const begun = (visit: Visit) => Date.parse(visit.startsAt) <= Date.now();
const open = (visit: Visit) => visit.status === "proposed" || visit.status === "confirmed";

/** After the start each side says in one tap whether the visit took place. */
export function VisitAnswer({
  lang,
  visit,
  side,
  otherName,
  answerBy,
  onDone,
}: {
  lang: Language;
  visit: Pick<Visit, "id" | "buyerSaid" | "sellerSaid">;
  side: "buyer" | "seller";
  otherName: string;
  /** Set once one side has answered. */
  answerBy?: string | null;
  onDone: () => void;
}) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  const mine = side === "buyer" ? visit.buyerSaid : visit.sellerSaid;
  const theirs = side === "buyer" ? visit.sellerSaid : visit.buyerSaid;
  const late = answerBy ? Date.parse(answerBy) < Date.now() : false;
  const until = answerBy ? dayTime(answerBy, lang) : null;
  const say = (action: "complete" | "no-show") =>
    run(() => api(`/visits/${visit.id}/${action}`, { method: "POST", body: {} })).then(onDone);

  if (mine) {
    return (
      <p role="status">
        {mine === "yes"
          ? t("You said: we met.", "आपने कहा: हम मिले।")
          : t("You said: we did not meet.", "आपने कहा: हम नहीं मिले।")}{" "}
        {late
          ? t(`${otherName} did not answer. Your answer counts.`, `${otherName} ने जवाब नहीं दिया। आपका जवाब माना जाएगा।`)
          : t(`Still to answer: ${otherName}.`, `जवाब बाकी है: ${otherName}।`)}{" "}
        {!late &&
          until &&
          t(
            `They can answer until ${until}. After that your answer counts.`,
            `वे ${until} तक जवाब दे सकते हैं। उसके बाद आपका जवाब माना जाएगा।`,
          )}
      </p>
    );
  }
  if (theirs && late) {
    return (
      <p>
        {t(
          `The time to answer has passed. The answer of ${otherName} counts.`,
          `जवाब देने का समय निकल गया। ${otherName} का जवाब माना जाएगा।`,
        )}
      </p>
    );
  }
  return (
    <div className={ui.stack}>
      <p>
        <strong>{t("Did the visit take place?", "क्या विज़िट हुई?")}</strong>{" "}
        {theirs
          ? t(`${otherName} has answered. Still to answer: you.`, `${otherName} ने जवाब दे दिया है। आपका जवाब बाकी है।`)
          : t(`Still to answer: you and ${otherName}.`, `आपका और ${otherName} का जवाब बाकी है।`)}{" "}
        {theirs &&
          until &&
          t(`Answer until ${until}, or their answer counts.`, `${until} तक जवाब दें, नहीं तो उनका जवाब माना जाएगा।`)}
      </p>
      <div className={ui.row}>
        <button type="button" className={ui.button} disabled={busy} onClick={() => say("complete")}>
          {t("We met", "हम मिले")}
        </button>
        <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={() => say("no-show")}>
          {t("We did not meet", "हम नहीं मिले")}
        </button>
      </div>
      <Problem error={error} lang={lang} />
    </div>
  );
}

/** The chat does not carry the last day to answer, so it is read from the person's visits. */
function ChatAnswer(props: {
  lang: Language;
  visit: Visit;
  side: "buyer" | "seller";
  otherName: string;
  onDone: () => void;
}) {
  const answered = props.visit.buyerSaid || props.visit.sellerSaid;
  const { data } = useLoad<{ items: { id: string; answerBy: string | null }[] }>(answered ? "/me/visits" : null);
  return <VisitAnswer {...props} answerBy={data?.items.find((item) => item.id === props.visit.id)?.answerBy} />;
}

export function VisitBox({
  lang,
  chat,
  myId,
  reload,
}: {
  lang: Language;
  chat: Conversation;
  myId: string;
  reload: () => void;
}) {
  const t = pick(lang);
  const [at, setAt] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const buying = chat.buyerId === myId;
  const side = buying ? "buyer" : "seller";
  const otherName = buying ? chat.sellerName : chat.buyerName;
  const visits: Visit[] = chat.visits ?? [];
  const upcoming = visits.find((item) => open(item) && !begun(item));
  const past = visits.filter((item) => begun(item) && item.status !== "cancelled");
  const unsettled = past.filter(open);
  const shownPast = unsettled.length ? unsettled : upcoming ? [] : past.slice(0, 1);
  /** Whoever of an office asked, it was the seller's side. */
  const weAsked = upcoming && (upcoming.proposedBy === chat.buyerId) === buying;
  const stopped = chat.blocked || Boolean(chat.closedAt);
  /** The chat is loaded again even after a refusal, which mostly means that this page is behind. */
  const act = (path: string, body: object = {}) =>
    run(async () => {
      await api(path, { method: "POST", body });
      setAt("");
    }).then(reload);
  const cancel = (id: string, label: string) => (
    <button
      type="button"
      data-hold=""
      className={`${ui.button} ${ui.danger}`}
      disabled={busy}
      onClick={() => act(`/visits/${id}/cancel`)}
    >
      {label}
    </button>
  );
  return (
    <section className={ui.stack}>
      <h2>{t("Visit", "विज़िट")}</h2>
      {shownPast.map((visit) => (
        <div key={visit.id} className={ui.stack}>
          <p>
            {dayTime(visit.startsAt, lang)} <Badge tone={toneOf(visit.status)}>{statusName(lang, visit.status)}</Badge>
          </p>
          {visit.status === "confirmed" && (
            <ChatAnswer lang={lang} visit={visit} side={side} otherName={otherName} onDone={reload} />
          )}
          {visit.status === "proposed" && (
            <>
              <p>
                {t(
                  "Nobody accepted this time before it passed. You can suggest a new one.",
                  "समय निकलने से पहले इसे किसी ने स्वीकार नहीं किया। आप नया समय सुझा सकते हैं।",
                )}
              </p>
              <div className={ui.row}>{cancel(visit.id, t("Remove", "हटाएँ"))}</div>
            </>
          )}
          {visit.status === "disputed" && (
            <p>
              {t(
                "You two gave different answers. Our staff will look at it and tell you both.",
                "आप दोनों के जवाब अलग हैं। हमारे कर्मचारी इसे देखकर आप दोनों को बताएँगे।",
              )}
            </p>
          )}
          {visit.status === "completed" && (
            <a href={`/${lang}/account/visits`}>{t("Write a review on the visits page", "विज़िट पेज पर समीक्षा लिखें")}</a>
          )}
        </div>
      ))}
      {upcoming && (
        <>
          <p>
            {dayTime(upcoming.startsAt, lang)}{" "}
            <Badge tone={toneOf(upcoming.status)}>{statusName(lang, upcoming.status)}</Badge>
          </p>
          {upcoming.status === "proposed" && weAsked && (
            <p className={ui.help}>{t(`Waiting for ${otherName}.`, `${otherName} का इंतज़ार है।`)}</p>
          )}
          <div className={ui.row}>
            {upcoming.status === "proposed" && !weAsked && !stopped && (
              <button
                type="button"
                className={ui.button}
                disabled={busy}
                onClick={() => act(`/visits/${upcoming.id}/confirm`)}
              >
                {t("Accept", "स्वीकार करें")}
              </button>
            )}
            {cancel(upcoming.id, t("Cancel", "रद्द करें"))}
          </div>
          {upcoming.status === "confirmed" && (
            <>
              <button
                type="button"
                className={`${ui.button} ${ui.quiet}`}
                disabled={busy}
                onClick={async () => {
                  const reply = await run(() =>
                    api<{ token: string }>(`/visits/${upcoming.id}/share`, { method: "POST", body: {} }),
                  );
                  if (!reply) return;
                  const url = `${location.origin}/${lang}/shared-visit/${reply.token}`;
                  setLink(url);
                  if (navigator.share) navigator.share({ url }).catch(() => {});
                  else navigator.clipboard?.writeText(url).catch(() => {});
                }}
              >
                {t("Tell someone you trust", "किसी भरोसेमंद को बताएँ")}
              </button>
              {link && (
                <p className={ui.help}>
                  {t("Send them this link. It ends after the visit:", "उन्हें यह लिंक भेजें। विज़िट के बाद यह बंद हो जाएगा:")}{" "}
                  <a href={link}>{link}</a>
                </p>
              )}
            </>
          )}
        </>
      )}
      {chat.privateUnit && (
        <p>
          {t("Flat or door number:", "फ़्लैट या दरवाज़ा नंबर:")} <strong>{chat.privateUnit}</strong>
        </p>
      )}
      {!stopped && (
        <form
          className={ui.stack}
          onSubmit={(event) => {
            event.preventDefault();
            const startsAt = typedTime(at);
            void act(upcoming ? `/visits/${upcoming.id}/change` : `/conversations/${chat.id}/visits`, { startsAt });
          }}
        >
          <label className={ui.stack} style={{ gap: 6 }} htmlFor="visit-time">
            <span style={{ fontWeight: 600 }}>
              {upcoming ? t("Suggest another time", "दूसरा समय सुझाएँ") : t("Suggest a time", "समय सुझाएँ")}
            </span>
            <When
              lang={lang}
              className={ui.input}
              id="visit-time"
              type="datetime-local"
              required
              min={fieldTime(new Date(Date.now() + 3_600_000))}
              value={at}
              onChange={(event) => setAt(event.target.value)}
            />
            <span className={ui.help}>{t("In India time", "भारतीय समय में")}</span>
          </label>
          <button type="submit" className={`${ui.button} ${ui.quiet}`} disabled={busy || !at}>
            {t("Suggest", "सुझाएँ")}
          </button>
        </form>
      )}
      <Problem error={error} lang={lang} />
      {error?.code === "IDENTITY_NEEDED" && (
        <a href={`/${lang}/account/settings#identity`}>{t("Check my identity", "मेरी पहचान जाँचें")}</a>
      )}
      {error?.code === "PHONE_NEEDED" && buying && (
        <a href={`/${lang}/account/settings`}>{t("Confirm my mobile number", "अपने मोबाइल नंबर की पुष्टि करें")}</a>
      )}
    </section>
  );
}
