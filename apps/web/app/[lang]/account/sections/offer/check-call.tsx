"use client";

import { useEffect, useRef } from "react";
import { connect } from "@/lib/live";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import { type CallEvent, CallPanel } from "../call";

/**
 * The video check of land, answered here when our reviewer calls. It uses the call of the chat: a
 * check call names no conversation, so none is given, and events of other calls are left out.
 */
export function CheckCall({
  lang,
  checkId,
  callId,
  myId,
}: {
  lang: Language;
  checkId: string;
  /** Set when the reviewer was already calling as the page loaded. */
  callId: string | null;
  myId: string;
}) {
  const t = pick(lang);
  const events = useRef<(event: CallEvent) => void>(() => {});
  const live = useRef<ReturnType<typeof connect> | null>(null);
  const ours = useRef(new Set<string>());
  const send = useRef((event: object) => live.current?.send(event) ?? false);
  const waiting = useRef(callId);
  waiting.current = callId;
  const open = useRef(false);
  /** Shows a call whose ringing was not heard on this connection. */
  const show = useRef(() => {
    const id = waiting.current;
    if (!open.current || !id || ours.current.has(id)) return;
    ours.current.add(id);
    events.current({ type: "call.changed", data: { callId: id, outcome: "ringing", medium: "browser_video" } });
  });
  useEffect(() => {
    live.current = connect({
      onState: (now) => {
        open.current = now;
      },
      onOpen: () => show.current(),
      onEvent: (event) => {
        const { data } = event;
        if (data?.liveVideoCheckId === checkId) ours.current.add(data.callId);
        if (ours.current.has(data?.callId)) events.current(event);
      },
    });
    return () => live.current?.close();
  }, [checkId]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a call found by asking the server is shown once
  useEffect(() => show.current(), [callId]);
  return (
    <CallPanel
      lang={lang}
      conversationId={undefined as unknown as string}
      myId={myId}
      otherName={t("our reviewer", "हमारे जाँचकर्ता")}
      canCall={false}
      events={events}
      send={send.current}
    />
  );
}
