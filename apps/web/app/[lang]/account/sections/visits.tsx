"use client";

import { useState } from "react";
import { Badge, Field, Problem, toneOf, Waiting } from "@/components/forms";
import { Nothing } from "@/components/nothing";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, statusName } from "@/lib/text";
import styles from "../account.module.css";
import type { SectionProps } from "../section";
import { VisitAnswer } from "./chat/visit-card";

interface Visit {
  id: string;
  startsAt: string;
  status: string;
  conversationId: string;
  propertyId: string;
  typedAddress: string;
  otherName: string;
  reviewed: boolean;
  side: "buyer" | "seller";
  buyerSaid: "yes" | "no" | null;
  sellerSaid: "yes" | "no" | null;
  answerBy: string | null;
}

interface AboutMe {
  id: string;
  rating: number;
  body: string;
  reply: string | null;
  author: string;
}

export function Visits({ lang }: SectionProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Visit[] }>("/me/visits");
  const reviews = useLoad<{ items: AboutMe[] }>("/me/reviews");
  return (
    <>
      <h1>{t("Visits", "विज़िट")}</h1>
      <div className={ui.section}>
        {!data && <Waiting error={error} lang={lang} retry={reload} />}
        {data?.items.length === 0 && (
          <Nothing>
            <p>{t("No visits yet. Suggest a time in a chat.", "अभी कोई विज़िट नहीं। बातचीत में समय सुझाएँ।")}</p>
          </Nothing>
        )}
        <ul className={`${ui.items} ${styles.rows}`}>
          {data?.items.map((visit) => (
            <li key={visit.id}>
              <Leaf lang={lang} at={visit.startsAt} />
              <div className={`${ui.row} ${ui.between}`}>
                <strong>{dayTime(visit.startsAt, lang)}</strong>
                <Badge tone={toneOf(visit.status)}>{statusName(lang, visit.status)}</Badge>
              </div>
              <p>
                {visit.otherName}, <a href={`/${lang}/property/${visit.propertyId}`}>{visit.typedAddress}</a>
              </p>
              {visit.status === "confirmed" && Date.parse(visit.startsAt) <= Date.now() && (
                <VisitAnswer
                  lang={lang}
                  visit={visit}
                  side={visit.side}
                  otherName={visit.otherName}
                  answerBy={visit.answerBy}
                  onDone={reload}
                />
              )}
              {visit.status === "proposed" && Date.parse(visit.startsAt) <= Date.now() && (
                <p>{t("Nobody accepted this time before it passed.", "समय निकलने से पहले इसे किसी ने स्वीकार नहीं किया।")}</p>
              )}
              {visit.status === "disputed" && (
                <p>
                  {t(
                    "You two gave different answers. Our staff will look at it and tell you both.",
                    "आप दोनों के जवाब अलग हैं। हमारे कर्मचारी इसे देखकर आप दोनों को बताएँगे।",
                  )}
                </p>
              )}
              <a href={`/${lang}/account/messages/${visit.conversationId}`}>{t("Open the chat", "बातचीत खोलें")}</a>
              {visit.status === "completed" && !visit.reviewed && <Review lang={lang} visit={visit} onSent={reload} />}
            </li>
          ))}
        </ul>
      </div>
      {reviews.data && reviews.data.items.length > 0 && (
        <section className={ui.section}>
          <h2>{t("Reviews about you", "आपके बारे में समीक्षाएँ")}</h2>
          <ul className={ui.items}>
            {reviews.data.items.map((review) => (
              <li key={review.id}>
                <p>
                  <strong>{t(`${review.rating} of 5`, `5 में से ${review.rating}`)}</strong>, {review.author}
                </p>
                <p>{review.body}</p>
                {review.reply ? (
                  <p className={ui.note}>
                    {t("Your reply:", "आपका जवाब:")} {review.reply}
                  </p>
                ) : (
                  <Reply lang={lang} id={review.id} onSent={reviews.reload} />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** The day as on a calendar leaf. The words beside it say the same. */
function Leaf({ lang, at }: { lang: Language; at: string }) {
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(lang === "hi" ? "hi-IN-u-nu-latn" : "en-IN", {
      timeZone: "Asia/Kolkata",
      ...options,
    }).format(new Date(at));
  return (
    <span className={`${styles.sign} ${styles.date}`} aria-hidden="true">
      {part({ day: "numeric" })}
      <small>{part({ month: "short" })}</small>
    </span>
  );
}

function Reply({ lang, id, onSent }: { lang: Language; id: string; onSent: () => void }) {
  const t = pick(lang);
  const [text, setText] = useState("");
  const { busy, error, run } = useAction();
  return (
    <form
      className={ui.stack}
      onSubmit={async (event) => {
        event.preventDefault();
        if (await run(() => api(`/reviews/${id}/reply`, { method: "POST", body: { reply: text } }))) onSent();
      }}
    >
      <Field
        label={t("Reply", "जवाब")}
        help={t("You can reply once. Everyone can read it.", "आप एक बार जवाब दे सकते हैं। इसे सब पढ़ सकते हैं।")}
      >
        {(field) => (
          <textarea
            {...field}
            required
            minLength={2}
            maxLength={1000}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        )}
      </Field>
      <Problem error={error} lang={lang} />
      <button type="submit" className={`${ui.button} ${ui.quiet}`} disabled={busy}>
        {t("Publish the reply", "जवाब प्रकाशित करें")}
      </button>
    </form>
  );
}

function Review({ lang, visit, onSent }: { lang: Language; visit: Visit; onSent: () => void }) {
  const t = pick(lang);
  const [rating, setRating] = useState("");
  const [body, setBody] = useState("");
  const { busy, error, run } = useAction();
  return (
    <details>
      <summary>{t("Write a review", "समीक्षा लिखें")}</summary>
      <form
        className={`${ui.stack} ${ui.section}`}
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            await run(() =>
              api(`/visits/${visit.id}/review`, { method: "POST", body: { rating: Number(rating), body } }),
            )
          )
            onSent();
        }}
      >
        <Field label={t("Rating", "रेटिंग")}>
          {(field) => (
            <select {...field} required value={rating} onChange={(event) => setRating(event.target.value)}>
              <option value="">{t("Choose", "चुनें")}</option>
              {[5, 4, 3, 2, 1].map((value) => (
                <option key={value} value={value}>
                  {t(`${value} of 5`, `5 में से ${value}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label={t(`How was meeting ${visit.otherName}?`, `${visit.otherName} से मिलना कैसा रहा?`)}
          help={t("Everyone can read this.", "इसे सब पढ़ सकते हैं।")}
        >
          {(field) => (
            <textarea
              {...field}
              required
              minLength={10}
              maxLength={2000}
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
          )}
        </Field>
        <Problem error={error} lang={lang} />
        <button type="submit" className={`${ui.button} ${ui.quiet}`} disabled={busy}>
          {t("Publish the review", "समीक्षा प्रकाशित करें")}
        </button>
      </form>
    </details>
  );
}
