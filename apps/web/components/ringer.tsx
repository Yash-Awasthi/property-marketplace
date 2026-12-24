"use client";

import { useEffect, useState } from "react";
import { connect } from "@/lib/live";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import ui from "./ui.module.css";

interface Ringing {
  conversationId: string;
  callId: string;
  medium: string;
  name: string;
}

/** Shows an incoming call on every account page, not only in the chat. */
export function Ringer({ lang }: { lang: Language }) {
  const t = pick(lang);
  const [call, setCall] = useState<Ringing | null>(null);
  useEffect(() => {
    const live = connect({
      onEvent: ({ type, data }) => {
        if (type === "call.changed" && data.outcome === "ringing") setCall(data);
        if (type === "call.changed" && data.ended) setCall((now) => (now?.callId === data.callId ? null : now));
        if (type === "session.ended") location.assign(`/${lang}/sign-in`);
      },
    });
    return () => live.close();
  }, [lang]);
  return (
    <div role="alert">
      {call && (
        <div className={`${ui.note} ${ui.good}`}>
          <p>
            <strong>{t(`${call.name} is calling.`, `${call.name} का कॉल आ रहा है।`)}</strong>
          </p>
          <a
            className={ui.button}
            href={`/${lang}/account/messages/${call.conversationId}?call=${call.callId}&medium=${call.medium}`}
          >
            {t("Open the call", "कॉल खोलें")}
          </a>
        </div>
      )}
    </div>
  );
}
