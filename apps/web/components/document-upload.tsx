"use client";

import { type CSSProperties, useEffect, useState, useSyncExternalStore } from "react";
import { ApiError, api, upload } from "@/lib/api";
import { duration } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, reasonText } from "@/lib/text";
import { FilePick } from "./file-pick";
import { Field, Problem } from "./forms";
import { Icon } from "./icon";
import ui from "./ui.module.css";
import { useAction, useLoad } from "./use";

/** A longer wait is shown as an error, so the person can come back later. */
const LONGEST_WAIT = 3600;

/** Where the server says to wait, waits and then does the work again. */
export async function sendPatiently<T>(work: () => Promise<T>, waits: (seconds: number) => void): Promise<T> {
  for (;;) {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof ApiError) || !["TRY_LATER", "TOO_MANY"].includes(error.code)) throw error;
      const seconds = Number(error.extra.retryAfter);
      if (!(seconds > 0 && seconds <= LONGEST_WAIT)) throw error;
      waits(seconds);
      await new Promise((done) => setTimeout(done, seconds * 1000));
      waits(0);
    }
  }
}

/** Sends the file of an upload that already has its row. It goes on from the last saved byte. */
export function sendBytes(
  table: "media" | "document",
  id: string,
  file: File,
  progress: (share: number) => void,
  waits: (seconds: number) => void,
) {
  return sendPatiently(async () => {
    try {
      await upload(table, id, file, progress);
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== "WRONG_STEP") throw error;
      // The server had the whole file, and only its answer was lost.
      const { state } = await api<{ state: string }>(`/uploads/${table}/${id}`);
      if (state === "uploading") throw error;
    }
  }, waits);
}

const watchConnection = (changed: () => void) => {
  addEventListener("online", changed);
  addEventListener("offline", changed);
  return () => {
    removeEventListener("online", changed);
    removeEventListener("offline", changed);
  };
};

export function Progress({ share, label, wait, lang }: { share: number; label: string; wait: number; lang: Language }) {
  const t = pick(lang);
  const online = useSyncExternalStore(
    watchConnection,
    () => navigator.onLine,
    () => true,
  );
  const percent = Math.round(share * 100);
  return (
    <div className={ui.sending} data-whole={percent >= 100 ? "" : undefined}>
      <span className={ui.ring} style={{ "--share": `${percent}%` } as CSSProperties} aria-hidden="true">
        <Icon name={percent >= 100 ? "check" : "arrow-up"} size={18} />
      </span>
      <p>
        <span>{label}</span> <strong>{percent}%</strong>
      </p>
      <div
        className={ui.bar}
        role="progressbar"
        aria-label={label}
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <span style={{ width: `${percent}%` }} />
      </div>
      <p className={ui.help} role="status">
        {!online
          ? t(
              "No connection. When it is back, we go on from where it stopped. Keep this page open.",
              "कनेक्शन नहीं है। वापस आने पर वहीं से आगे भेजेंगे। यह पेज खुला रखें।",
            )
          : percent >= 100
            ? t("The file is there. One moment.", "फ़ाइल पहुँच गई। एक पल रुकें।")
            : wait > 0 &&
              t(
                `The server cannot take the file now. We go on by ourselves after ${duration(wait, lang)}.`,
                `सर्वर अभी फ़ाइल नहीं ले पा रहा। ${duration(wait, lang)} बाद अपने आप आगे भेजेंगे।`,
              )}
      </p>
    </div>
  );
}

interface Paper {
  id: string;
  state: string;
  rejectedReason: string | null;
}

/** What became of a paper after it was sent. */
function PaperState({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const { data, reload } = useLoad<{ items: Paper[] }>("/me/documents");
  const paper = data?.items.find((item) => item.id === id);
  const waiting = !paper || paper.state === "uploading" || paper.state === "checking";
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(reload, 3000);
    return () => clearInterval(timer);
  }, [waiting, reload]);
  if (paper?.state === "rejected") {
    return (
      <p className={ui.fault} role="status">
        {t("The paper was refused:", "कागज़ स्वीकार नहीं हुआ:")} {reasonText(lang, paper.rejectedReason ?? "")}.{" "}
        {t("Send another file.", "दूसरी फ़ाइल भेजें।")}
      </p>
    );
  }
  return (
    <p className={waiting ? ui.checking : ui.accepted} role="status">
      {waiting
        ? t("The paper is sent. We are checking the file.", "कागज़ भेज दिया गया। फ़ाइल जाँची जा रही है।")
        : t("The file was accepted.", "फ़ाइल स्वीकार हो गई।")}
    </p>
  );
}

interface Sending {
  file: File;
  id?: string;
}

/** Sends one private paper and hands its id to the caller. */
export function DocumentUpload({
  lang,
  kind,
  label,
  help,
  onUploaded,
}: {
  lang: Language;
  kind: string;
  label: string;
  help?: string;
  onUploaded: (documentId: string, file: File) => Promise<unknown>;
}) {
  const t = pick(lang);
  const [share, setShare] = useState<number | null>(null);
  const [wait, setWait] = useState(0);
  const [failed, setFailed] = useState<Sending | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const send = (job: Sending) =>
    run(async () => {
      setFailed(null);
      setSent(null);
      setShare(0);
      try {
        if (!job.id) {
          const made = await sendPatiently(
            () =>
              api<{ id: string; notice?: string }>("/documents", {
                method: "POST",
                body: { kind, bytes: job.file.size },
              }),
            setWait,
          );
          job.id = made.id;
          setNotice(made.notice ?? null);
        }
        await sendBytes("document", job.id, job.file, setShare, setWait);
        setSent(job.id);
        await onUploaded(job.id, job.file);
      } catch (problem) {
        setFailed(job);
        throw problem;
      } finally {
        setShare(null);
      }
    });
  const about = [
    help,
    kind === "identity" &&
      t(
        "If you use an Aadhaar card, hide the first 8 digits first: only the last 4 may show.",
        "आधार कार्ड भेजें तो पहले शुरू के 8 अंक छिपाएँ: केवल आखिरी 4 अंक दिखें।",
      ),
    t("PDF or photo, up to 20 MB.", "PDF या फ़ोटो, 20 MB तक।"),
  ];
  return (
    <div className={ui.stack}>
      <Field label={label} help={about.filter(Boolean).join(" ")}>
        {(field) => (
          <FilePick
            lang={lang}
            {...field}
            accept="application/pdf,image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void send({ file });
            }}
          />
        )}
      </Field>
      {notice && <p className={ui.note}>{notice}</p>}
      {share !== null && (
        <Progress share={share} wait={wait} lang={lang} label={t("Sending the file", "फ़ाइल भेजी जा रही है")} />
      )}
      <Problem error={error} lang={lang} retry={failed ? () => send(failed) : undefined} />
      {sent && <PaperState key={sent} lang={lang} id={sent} />}
    </div>
  );
}
