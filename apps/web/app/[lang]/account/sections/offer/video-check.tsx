"use client";

import { type FormEvent, useEffect, useState } from "react";
import { Badge, Field, Problem, toneOf } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { When } from "@/components/when";
import { api } from "@/lib/api";
import { ask } from "@/lib/ask";
import { day, dayTime, typedTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { checkName, pick, statusName } from "@/lib/text";
import type { LiveCheck, OwnOffer } from "@/lib/types";
import { CallButtons } from "../call";
import { why } from "./why";

type Kind = LiveCheck["kind"];
type Check = LiveCheck & { callId: string | null };
interface Reply {
  needs: "video" | "visit" | "either" | "both" | null;
  asked: string | null;
  mayBook: Record<Kind, boolean>;
  items: Check[];
}

const PATH: Record<Kind, string> = { video: "live-video", visit: "site-visits" };
const MINUTE = 60_000;

/** The live checks as steps: offer times, wait for one to be accepted, then the call or the visit. */
export function Appointments({
  lang,
  offer,
  changed,
}: {
  lang: Language;
  offer: OwnOffer;
  /** Called when a check gets a new state, so that the rest of the page follows. */
  changed: () => void;
}) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<Reply>(`/offers/${offer.id}/live-checks`);
  const waiting = data?.items.some((item) => item.result === "pending" && !item.cancelledAt);
  // Staff accept, call and record at their own time.
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(reload, 15_000);
    return () => clearInterval(timer);
  }, [waiting, reload]);
  const results = data?.items.map((item) => `${item.id}:${item.result}`).join();
  const [seen, setSeen] = useState(results);
  useEffect(() => {
    if (results === seen) return;
    setSeen(results);
    if (seen !== undefined) changed();
  }, [results, seen, changed]);

  if (!data) return <Problem error={error} lang={lang} retry={reload} />;
  // A building needs no check, and its visit is optional.
  const kinds: Kind[] =
    data.needs === "video" ? ["video"] : data.needs === null || data.needs === "visit" ? ["visit"] : ["video", "visit"];
  return (
    <div className={ui.stack}>
      {data.asked && <p>{why(lang, data.asked)}</p>}
      {data.needs === "either" && (
        <p className={ui.help}>{t("One of these two checks is enough.", "इन दो जाँचों में से एक काफ़ी है।")}</p>
      )}
      <ol className={ui.items}>
        {kinds.map((kind) => (
          <li key={kind}>
            <Step lang={lang} offerId={offer.id} kind={kind} data={data} reload={reload} />
          </li>
        ))}
      </ol>
    </div>
  );
}

function Step({
  lang,
  offerId,
  kind,
  data,
  reload,
}: {
  lang: Language;
  offerId: string;
  kind: Kind;
  data: Reply;
  reload: () => void;
}) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  const [moving, setMoving] = useState(false);
  // The server answers newest first.
  const checks = data.items.filter((item) => item.kind === kind && !item.cancelledAt);
  const waiting = checks.find((item) => item.result === "pending" && !item.completedAt);
  const passed = checks.find(
    (item) => item.result === "passed" && (!item.expiresAt || Date.parse(item.expiresAt) > Date.now()),
  );
  const last = checks[0];
  const video = kind === "video";
  const since = waiting?.scheduledAt ? Date.now() - Date.parse(waiting.scheduledAt) : null;
  const joining =
    video && waiting?.acceptedAt && since !== null && since >= -15 * MINUTE && since <= 60 * MINUTE ? waiting : null;
  const cancel = async () =>
    (await ask(t("Cancel these times?", "यह समय रद्द करें?"), t("Yes, cancel", "हाँ, रद्द करें"))) &&
    run(async () => {
      await api(`/offers/${offerId}/${PATH[kind]}/cancel`, { method: "POST", body: {} });
      setMoving(false);
      reload();
    });
  const state = waiting
    ? waiting.acceptedAt
      ? t("Time accepted", "समय तय")
      : t("Waiting for us", "हमारा इंतज़ार")
    : passed
      ? statusName(lang, "passed")
      : last?.result === "failed"
        ? statusName(lang, "failed")
        : last
          ? statusName(lang, "ended")
          : t("Not booked", "तय नहीं");

  return (
    <div className={ui.stack}>
      <div className={`${ui.row} ${ui.between}`}>
        <h3>{checkName(lang, video ? "live_video" : "site_visit")}</h3>
        <Badge tone={toneOf(waiting ? "pending" : passed ? "passed" : (last?.result ?? ""))}>{state}</Badge>
      </div>
      <p className={ui.help}>
        {video
          ? t(
              "A video call of about 15 minutes, in which you walk the boundary with our reviewer.",
              "लगभग 15 मिनट की वीडियो कॉल, जिसमें आप हमारे जाँचकर्ता के साथ सीमा पर चलते हैं।",
            )
          : data.needs === null
            ? t(
                "Optional and free. Buyers then see dated photos and that the place was confirmed.",
                "वैकल्पिक और मुफ़्त। फिर खरीदार तारीख वाली फ़ोटो और जगह की पुष्टि देखते हैं।",
              )
            : t("Our staff see the land on the spot.", "हमारे कर्मचारी मौके पर ज़मीन देखते हैं।")}
      </p>
      {passed?.expiresAt && (
        <p>
          {t("Valid until", "कब तक मान्य")} {day(passed.expiresAt, lang)}
          {data.mayBook[kind] && t(". It ends soon: book again now.", "। यह जल्द खत्म होगी: अभी फिर समय लें।")}
        </p>
      )}
      {!waiting && !passed && last?.result === "failed" && last.reason && <p>{why(lang, last.reason)}</p>}
      {waiting && (
        <p role="status">
          {waiting.acceptedAt && waiting.scheduledAt
            ? `${t("Accepted time:", "तय समय:")} ${dayTime(waiting.scheduledAt, lang)}`
            : `${t("You offered:", "आपने ये समय दिए:")} ${waiting.proposedTimes.map((time) => dayTime(time, lang)).join("; ")}`}
        </p>
      )}
      {video && waiting?.acceptedAt && !joining && (
        <p className={ui.help}>
          {t(
            "Open this page from 15 minutes before. Our reviewer calls you here.",
            "तय समय से 15 मिनट पहले यह पेज खोलें। हमारे जाँचकर्ता आपको यहीं कॉल करेंगे।",
          )}
        </p>
      )}
      {joining && (
        <>
          <p>
            {t(
              "Keep this page open. When our reviewer calls, press Answer. You can also call our reviewer.",
              "यह पेज खुला रखें। जाँचकर्ता की कॉल आए तो “उठाएँ” दबाएँ। आप भी उन्हें कॉल कर सकते हैं।",
            )}
          </p>
          <CallButtons
            lang={lang}
            path={`/offers/${offerId}/live-video/call`}
            name={t("our reviewer", "हमारे जाँचकर्ता")}
            liveVideoCheckId={joining.id}
            media={["browser_video"]}
          />
        </>
      )}
      <Problem error={error} lang={lang} />
      {waiting && (
        <div className={ui.row}>
          <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setMoving(!moving)}>
            {t("Offer other times", "दूसरे समय दें")}
          </button>
          <button type="button" className={`${ui.button} ${ui.danger}`} disabled={busy} onClick={cancel}>
            {t("Cancel", "रद्द करें")}
          </button>
        </div>
      )}
      {(waiting ? moving : data.mayBook[kind]) && (
        <Times
          lang={lang}
          path={`/offers/${offerId}/${PATH[kind]}`}
          done={() => {
            setMoving(false);
            reload();
          }}
        />
      )}
      {!waiting && !passed && !data.mayBook[kind] && !video && data.needs === "both" && (
        <p className={ui.help}>
          {t("Book this after the video check has passed.", "वीडियो जाँच सही होने के बाद यह समय लें।")}
        </p>
      )}
    </div>
  );
}

function Times({ lang, path, done }: { lang: Language; path: string; done: () => void }) {
  const t = pick(lang);
  const [times, setTimes] = useState(["", "", ""]);
  const { busy, error, run } = useAction();
  const chosen = times.filter(Boolean);
  const send = async (event: FormEvent) => {
    event.preventDefault();
    const sent = await run(async () => {
      await api(path, { method: "POST", body: { times: chosen.map(typedTime) } });
      return true;
    });
    if (sent) done();
  };
  const fault = Object.entries(error?.fields ?? {}).find(([key]) => key.startsWith("times"))?.[1];
  return (
    <form className={ui.stack} onSubmit={send}>
      {times.map((value, index) => (
        <Field
          // biome-ignore lint/suspicious/noArrayIndexKey: always three, in the same order
          key={index}
          label={
            index
              ? t(`Another time (${index + 1}), if you like`, `चाहें तो एक और समय (${index + 1})`)
              : t("A time that suits you", "आपके लिए ठीक समय")
          }
          help={index ? undefined : t("In India time", "भारतीय समय में")}
          fault={index ? undefined : fault}
        >
          {(field) => (
            <When
              lang={lang}
              {...field}
              className={ui.input}
              type="datetime-local"
              required={index === 0}
              value={value}
              onChange={(event) => setTimes(times.map((old, at) => (at === index ? event.target.value : old)))}
            />
          )}
        </Field>
      ))}
      <Problem error={error} lang={lang} />
      <button type="submit" className={`${ui.button} ${ui.quiet}`} disabled={busy || !chosen.length}>
        {t("Send these times", "ये समय भेजें")}
      </button>
    </form>
  );
}
