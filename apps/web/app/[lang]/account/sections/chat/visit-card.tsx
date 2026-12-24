"use client";

import { useState } from "react";
import { Badge, Problem, toneOf } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, statusName } from "@/lib/text";
import type { Conversation } from "@/lib/types";

const localTime = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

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
  const visit = chat.visits?.find((item) => item.status === "proposed" || item.status === "confirmed");
  const act = (path: string, body: object = {}) =>
    run(async () => {
      await api(path, { method: "POST", body });
      setAt("");
      reload();
    });
  const start = at ? new Date(at).toISOString() : "";
  const begun = visit ? new Date(visit.startsAt).getTime() < Date.now() : false;
  return (
    <section className={ui.stack}>
      <h2>{t("Visit", "विज़िट")}</h2>
      {visit && (
        <>
          <p>
            {dayTime(visit.startsAt, lang)} <Badge tone={toneOf(visit.status)}>{statusName(lang, visit.status)}</Badge>
          </p>
          {visit.status === "proposed" && visit.proposedBy === myId && (
            <p className={ui.help}>{t("Waiting for the other person.", "दूसरे व्यक्ति का इंतज़ार है।")}</p>
          )}
          <div className={ui.row}>
            {visit.status === "proposed" && visit.proposedBy !== myId && !begun && (
              <button
                type="button"
                className={ui.button}
                disabled={busy}
                onClick={() => act(`/visits/${visit.id}/confirm`)}
              >
                {t("Accept", "स्वीकार करें")}
              </button>
            )}
            {visit.status === "confirmed" && begun && (
              <>
                <button
                  type="button"
                  className={ui.button}
                  disabled={busy}
                  onClick={() => act(`/visits/${visit.id}/complete`)}
                >
                  {t("We met", "हम मिले")}
                </button>
                <button
                  type="button"
                  className={`${ui.button} ${ui.quiet}`}
                  disabled={busy}
                  onClick={() => act(`/visits/${visit.id}/no-show`)}
                >
                  {t("They did not come", "वे नहीं आए")}
                </button>
              </>
            )}
            {!begun && (
              <button
                type="button"
                className={`${ui.button} ${ui.danger}`}
                disabled={busy}
                onClick={() => act(`/visits/${visit.id}/cancel`)}
              >
                {t("Cancel", "रद्द करें")}
              </button>
            )}
          </div>
          {visit.status === "confirmed" && chat.privateUnit && (
            <p>
              {t("Flat or door number:", "फ़्लैट या दरवाज़ा नंबर:")} <strong>{chat.privateUnit}</strong>
            </p>
          )}
          {visit.status === "confirmed" && !begun && (
            <>
              <button
                type="button"
                className={`${ui.button} ${ui.quiet}`}
                disabled={busy}
                onClick={async () => {
                  const reply = await run(() =>
                    api<{ token: string }>(`/visits/${visit.id}/share`, { method: "POST", body: {} }),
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
      {!begun && (
        <form
          className={ui.stack}
          onSubmit={(event) => {
            event.preventDefault();
            act(visit ? `/visits/${visit.id}/change` : `/conversations/${chat.id}/visits`, { startsAt: start });
          }}
        >
          <label className={ui.stack}>
            <span>{visit ? t("Suggest another time", "दूसरा समय सुझाएँ") : t("Suggest a time", "समय सुझाएँ")}</span>
            <input
              className={ui.input}
              type="datetime-local"
              required
              min={localTime(new Date(Date.now() + 3_600_000))}
              value={at}
              onChange={(event) => setAt(event.target.value)}
            />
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
    </section>
  );
}
