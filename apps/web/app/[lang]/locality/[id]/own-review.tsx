"use client";

import { type FormEvent, useEffect, useState } from "react";
import { Choices, Field, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { signInPath, useAction, useLoad } from "@/components/use";
import { api, looksSignedIn } from "@/lib/api";
import { ask } from "@/lib/ask";
import { numberOrText } from "@/lib/calculators";
import type { Language } from "@/lib/site";
import { pick, staffReason } from "@/lib/text";
import { Appeal } from "../../account/sections/offer/removal";
import { type Lived, RATED, type Ratings } from "./rated";

type Own = Ratings &
  Lived & { id: string; body: string; state: "waiting" | "shown" | "hidden"; hiddenReason: string | null };

export function OwnReview({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => setSignedIn(looksSignedIn()), []);
  if (signedIn === null) return null;
  if (!signedIn) {
    return (
      <p>
        <a
          href={`/${lang}/sign-in`}
          onClick={(event) => {
            event.currentTarget.href = signInPath(lang);
          }}
        >
          {t("Sign in to write a review of this place", "इस जगह की समीक्षा लिखने के लिए साइन इन करें")}
        </a>
      </p>
    );
  }
  return <Mine lang={lang} id={id} />;
}

function Mine({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const path = `/localities/${id}/reviews/mine`;
  const { data, error, reload } = useLoad<{ review: Own | null }>(path);
  const [saved, setSaved] = useState("");
  useEffect(() => {
    const { said, ...rest } = history.state ?? {};
    if (!said) return;
    setSaved(said);
    history.replaceState(rest, "");
  }, []);
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const { review } = data;
  const changed = (news: string) => {
    // The server makes the list above, so the page is asked for again. The news outlives that in the history.
    history.replaceState({ ...history.state, said: news }, "");
    location.reload();
  };
  return (
    <div className={ui.stack}>
      <h3>{review ? t("Your review", "आपकी समीक्षा") : t("Write a review", "समीक्षा लिखें")}</h3>
      <p role="status">{saved}</p>
      {review?.state === "waiting" && (
        <p className={ui.note}>
          {t(
            "A reviewer will look at it first. Only you can see it until then.",
            "पहले जाँचकर्ता इसे देखेगा। तब तक यह केवल आपको दिखती है।",
          )}
        </p>
      )}
      {review?.state === "hidden" ? (
        <>
          <p className={ui.note}>
            {t("Your review is hidden.", "आपकी समीक्षा छिपाई गई है।")} {staffReason(lang, review.hiddenReason ?? "other")}
          </p>
          <p>{review.body}</p>
          <Appeal lang={lang} path={`/decisions/${review.id}/appeal`} />
        </>
      ) : (
        <Form key={review?.id ?? "new"} lang={lang} path={path} review={review} changed={changed} />
      )}
    </div>
  );
}

function Form({
  lang,
  path,
  review,
  changed,
}: {
  lang: Language;
  path: string;
  review: Own | null;
  changed: (news: string) => void;
}) {
  const t = pick(lang);
  const [ratings, setRatings] = useState<Record<string, string>>(
    Object.fromEntries(RATED.map(([key]) => [key, String(review?.[key] ?? "")])),
  );
  const [body, setBody] = useState(review?.body ?? "");
  const [lives, setLives] = useState<Lived["lives"]>(review?.lives ?? "now");
  const [fromYear, setFromYear] = useState(String(review?.fromYear ?? ""));
  const [toYear, setToYear] = useState(String(review?.toYear ?? ""));
  const { busy, error, run } = useAction();

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const sent = await run(() =>
      api(path, {
        method: "PUT",
        body: {
          ...Object.fromEntries(Object.entries(ratings).map(([key, value]) => [key, numberOrText(value)])),
          body,
          lives,
          fromYear: numberOrText(fromYear),
          toYear: lives === "before" ? numberOrText(toYear) : null,
        },
      }),
    );
    if (sent) changed(t("Your review is saved.", "आपकी समीक्षा सहेज ली गई।"));
  };
  const remove = async () => {
    const sure = await ask(
      t("Delete your review?", "अपनी समीक्षा हटाएँ?"),
      t("Yes, delete it", "हाँ, हटाएँ"),
      t("This cannot be undone.", "इसे वापस नहीं लाया जा सकता।"),
    );
    if (!sure) return;
    const done = await run(async () => {
      await api(path, { method: "DELETE" });
      return true;
    });
    if (done) changed(t("Your review is deleted.", "आपकी समीक्षा हटा दी गई।"));
  };
  const year = (label: string, value: string, set: (value: string) => void, fault?: string) => (
    <Field label={label} fault={fault}>
      {(field) => (
        <input {...field} inputMode="numeric" maxLength={4} value={value} onChange={(e) => set(e.target.value)} />
      )}
    </Field>
  );

  return (
    <form className={ui.stack} onSubmit={send}>
      {RATED.map(([key, en, hi]) => (
        <Field key={key} label={t(en, hi)} fault={error?.fields[key]}>
          {(field) => (
            <select {...field} value={ratings[key]} onChange={(e) => setRatings({ ...ratings, [key]: e.target.value })}>
              <option value="">{t("Not rated", "अंक नहीं दिए")}</option>
              {[1, 2, 3, 4, 5].map((value) => (
                <option key={value} value={value}>
                  {value === 1 ? t("1, bad", "1, खराब") : value === 5 ? t("5, good", "5, अच्छा") : value}
                </option>
              ))}
            </select>
          )}
        </Field>
      ))}
      <p className={ui.help}>
        {t("5 is always the best. For noise, 5 means quiet.", "5 सबसे अच्छा है। शोर में 5 का मतलब शांत।")}
      </p>
      <Choices
        label={t("Do you live here?", "क्या आप यहाँ रहते हैं?")}
        value={lives}
        options={[
          ["now", t("I live here now", "अभी रहता/रहती हूँ")],
          ["before", t("I lived here before", "पहले रहता/रहती था/थी")],
        ]}
        onChange={setLives}
      />
      {year(t("From which year (optional)", "किस साल से (वैकल्पिक)"), fromYear, setFromYear, error?.fields.fromYear)}
      {lives === "before" &&
        year(t("Until which year (optional)", "किस साल तक (वैकल्पिक)"), toYear, setToYear, error?.fields.toYear)}
      <Field
        label={t("What is it like to live here?", "यहाँ रहना कैसा है?")}
        help={t(
          "At least 10 letters. Write about the place, not about people. No phone numbers.",
          "कम से कम 10 अक्षर। जगह के बारे में लिखें, लोगों के बारे में नहीं। फ़ोन नंबर न लिखें।",
        )}
        fault={error?.fields.body}
      >
        {(field) => (
          <textarea
            {...field}
            required
            minLength={10}
            maxLength={2000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        )}
      </Field>
      <Problem error={error} lang={lang} />
      <div className={ui.row}>
        <button type="submit" className={ui.button} disabled={busy}>
          {review ? t("Save the changes", "बदलाव सहेजें") : t("Publish the review", "समीक्षा भेजें")}
        </button>
        {review && (
          <button type="button" className={`${ui.button} ${ui.danger}`} disabled={busy} onClick={remove}>
            {t("Delete my review", "मेरी समीक्षा हटाएँ")}
          </button>
        )}
      </div>
    </form>
  );
}
