"use client";

import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import styles from "./chat.module.css";

export interface CallEvent {
  type: string;
  // biome-ignore lint/suspicious/noExplicitAny: checked by type where it is used
  data: any;
}

type Medium = "browser_voice" | "browser_video";
interface Current {
  id: string;
  medium: Medium;
  mine: boolean;
  state: "ringing" | "talking";
}

interface Props {
  lang: Language;
  conversationId: string;
  myId: string;
  otherName: string;
  canCall: boolean;
  /** Events are handed over one by one. As state, two that arrive together would become one. */
  events: RefObject<(event: CallEvent) => void>;
  send: (event: object) => boolean;
}

/** A relay server hides each person's internet address. Without one the browsers connect directly. */
const servers = (): RTCConfiguration => {
  const own = process.env.NEXT_PUBLIC_ICE_SERVERS;
  if (!own) return { iceServers: [] };
  const iceServers = JSON.parse(own) as RTCIceServer[];
  const relay = iceServers.some((server) => [server.urls].flat().some((url) => url.startsWith("turn")));
  return { iceServers, iceTransportPolicy: relay ? "relay" : "all" };
};

export function CallPanel({ lang, conversationId, myId, otherName, canCall, events, send }: Props) {
  const t = pick(lang);
  const [call, setCall] = useState<Current | null>(null);
  const [note, setNote] = useState("");
  const [recording, setRecording] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [file, setFile] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const peer = useRef<RTCPeerConnection | null>(null);
  const local = useRef<MediaStream | null>(null);
  const mine = useRef<HTMLVideoElement>(null);
  const theirs = useRef<HTMLVideoElement>(null);
  const early = useRef<RTCIceCandidateInit[]>([]);
  const parts = useRef(new Map<string, string[]>());
  const order = useRef(Promise.resolve());
  const current = useRef(call);
  current.current = call;

  const hangUp = useCallback(() => {
    peer.current?.close();
    peer.current = null;
    for (const track of local.current?.getTracks() ?? []) track.stop();
    local.current = null;
    early.current = [];
    setCall(null);
    setRecording(false);
    setAgreed(false);
  }, []);
  useEffect(() => hangUp, [hangUp]);

  const prepare = useCallback(
    async (now: Current) => {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: now.medium === "browser_video" });
      local.current = stream;
      if (mine.current) mine.current.srcObject = stream;
      const made = new RTCPeerConnection(servers());
      for (const track of stream.getTracks()) made.addTrack(track, stream);
      made.ontrack = ({ streams }) => {
        if (theirs.current) theirs.current.srcObject = streams[0]!;
      };
      made.onicecandidate = ({ candidate }) => {
        if (candidate) send({ type: "call.signal", callId: now.id, signal: { candidate: candidate.toJSON() } });
      };
      made.onconnectionstatechange = () => {
        if (made.connectionState === "failed") {
          api(`/calls/${now.id}/end`, { method: "POST", body: {} }).catch(() => {});
          setNote(t("The connection was lost.", "कनेक्शन टूट गया।"));
          hangUp();
        }
      };
      peer.current = made;
      return made;
    },
    [send, hangUp, t],
  );

  const noDevice = useCallback(
    () => setNote(t("The browser did not allow the microphone or camera.", "ब्राउज़र ने माइक या कैमरा की अनुमति नहीं दी।")),
    [t],
  );

  const signal = useCallback(
    async (callId: string, value: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) => {
      const now = current.current;
      if (now?.id !== callId) return;
      if (value.description) {
        const connection = peer.current ?? (await prepare(now));
        await connection.setRemoteDescription(value.description);
        for (const candidate of early.current.splice(0)) await connection.addIceCandidate(candidate);
        if (value.description.type === "offer") {
          await connection.setLocalDescription();
          send({ type: "call.signal", callId, signal: { description: connection.localDescription } });
        }
      } else if (value.candidate) {
        if (peer.current?.remoteDescription) await peer.current.addIceCandidate(value.candidate);
        else early.current.push(value.candidate);
      }
    },
    [prepare, send],
  );

  events.current = ({ type, data }) => {
    if (type === "call.signal") {
      const list = parts.current.get(data.batch) ?? [];
      list[data.part] = data.text;
      parts.current.set(data.batch, list);
      if (list.filter((text) => text !== undefined).length === data.parts) {
        parts.current.delete(data.batch);
        const value = JSON.parse(list.join(""));
        order.current = order.current.then(() => signal(data.callId, value)).catch(noDevice);
      }
      return;
    }
    if (data.conversationId !== conversationId || !data.callId) return;
    if (data.outcome === "ringing" && data.from !== myId) {
      setNote("");
      setCall({ id: data.callId, medium: data.medium, mine: false, state: "ringing" });
    } else if (data.ended) {
      if (current.current?.id !== data.callId) return;
      if (data.outcome === "declined") setNote(t("They could not take the call.", "वे कॉल नहीं ले सके।"));
      if (data.outcome === "missed")
        setNote(t("No answer. We left them a notice.", "जवाब नहीं मिला। हमने उन्हें सूचना दे दी।"));
      hangUp();
    } else if (data.outcome === "answered" && current.current?.id === data.callId) {
      const now = { ...current.current!, state: "talking" as const };
      setCall(now);
      current.current = now;
      if (now.mine && !peer.current) {
        prepare(now)
          .then(async (connection) => {
            await connection.setLocalDescription();
            send({ type: "call.signal", callId: now.id, signal: { description: connection.localDescription } });
          })
          .catch(noDevice);
      }
    } else if ("recording" in data) setRecording(data.recording);
  };

  // Opened from the notice on another page.
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const id = query.get("call");
    if (id)
      setCall({
        id,
        medium: query.get("medium") === "browser_video" ? "browser_video" : "browser_voice",
        mine: false,
        state: "ringing",
      });
  }, []);

  // A weak connection keeps the voice and gives up the picture.
  useEffect(() => {
    if (call?.state !== "talking" || call.medium !== "browser_video") return;
    let bad = 0;
    const timer = setInterval(async () => {
      const stats = await peer.current?.getStats();
      let lost = 0;
      stats?.forEach((entry) => {
        if (entry.type === "remote-inbound-rtp") lost = Math.max(lost, entry.fractionLost ?? 0);
      });
      bad = lost > 0.12 ? bad + 1 : 0;
      if (bad < 3) return;
      for (const track of local.current?.getVideoTracks() ?? []) track.enabled = false;
      setNote(
        t(
          "The connection is weak, so your picture is off. The voice goes on.",
          "कनेक्शन कमज़ोर है, इसलिए आपकी तस्वीर बंद है। आवाज़ जारी है।",
        ),
      );
      clearInterval(timer);
    }, 3000);
    return () => clearInterval(timer);
  }, [call, t]);

  // Both agreed: each browser keeps its own copy. Nothing is stored on the server.
  useEffect(() => {
    const other = theirs.current?.srcObject;
    if (!recording || !local.current || !(other instanceof MediaStream)) return;
    const context = new AudioContext();
    const mix = context.createMediaStreamDestination();
    for (const stream of [local.current, other]) {
      if (stream.getAudioTracks().length) context.createMediaStreamSource(stream).connect(mix);
    }
    const recorder = new MediaRecorder(mix.stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = ({ data }) => chunks.push(data);
    recorder.onstop = () => {
      setFile(URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType })));
      context.close();
    };
    recorder.start(1000);
    return () => recorder.stop();
  }, [recording]);

  const start = (medium: Medium) =>
    run(async () => {
      setNote("");
      setFile(null);
      const made = await api<{ id: string }>(`/conversations/${conversationId}/calls`, {
        method: "POST",
        body: { medium },
      });
      setCall({ id: made.id, medium, mine: true, state: "ringing" });
    });
  const act = (action: "answer" | "decline" | "end") =>
    run(async () => {
      if (!call) return;
      await api(`/calls/${call.id}/${action}`, { method: "POST", body: {} });
      if (action !== "answer") hangUp();
    });
  const agree = (value: boolean) =>
    run(async () => {
      if (!call) return;
      const reply = await api<{ recording: boolean }>(`/calls/${call.id}/recording-consent`, {
        method: "PUT",
        body: { agree: value },
      });
      setAgreed(value);
      setRecording(reply.recording);
    });

  if (!call) {
    return (
      <div className={ui.stack}>
        {canCall && (
          <div className={ui.row}>
            <button
              type="button"
              className={`${ui.button} ${ui.quiet}`}
              disabled={busy}
              onClick={() => start("browser_voice")}
            >
              {t("Call", "कॉल करें")}
            </button>
            <button
              type="button"
              className={`${ui.button} ${ui.quiet}`}
              disabled={busy}
              onClick={() => start("browser_video")}
            >
              {t("Video call", "वीडियो कॉल")}
            </button>
          </div>
        )}
        {note && <p role="status">{note}</p>}
        {file && (
          <a href={file} download="call.webm">
            {t("Save the recording on this device", "रिकॉर्डिंग इस उपकरण पर सहेजें")}
          </a>
        )}
        <Problem error={error} lang={lang} />
        {error?.code === "IDENTITY_NEEDED" && (
          <a href={`/${lang}/account/settings#identity`}>{t("Check my identity", "मेरी पहचान जाँचें")}</a>
        )}
      </div>
    );
  }
  return (
    <div className={styles.call}>
      <p role="status">
        <strong>
          {call.state === "talking"
            ? t(`On a call with ${otherName}`, `${otherName} से बात हो रही है`)
            : call.mine
              ? t(`Calling ${otherName}`, `${otherName} को कॉल जा रही है`)
              : t(`${otherName} is calling`, `${otherName} का कॉल आ रहा है`)}
        </strong>{" "}
        {recording && t("Recording.", "रिकॉर्डिंग हो रही है।")} {note}
      </p>
      <div className={styles.videos} hidden={call.state !== "talking" || call.medium !== "browser_video"}>
        {/* biome-ignore lint/a11y/useMediaCaption: a live conversation has no caption file */}
        <video ref={theirs} autoPlay playsInline />
        <video ref={mine} autoPlay playsInline muted />
      </div>
      <div className={ui.row}>
        {call.state === "ringing" && !call.mine && (
          <>
            <button type="button" className={ui.button} disabled={busy} onClick={() => act("answer")}>
              {t("Answer", "उठाएँ")}
            </button>
            <button
              type="button"
              className={`${ui.button} ${ui.danger}`}
              disabled={busy}
              onClick={() => act("decline")}
            >
              {t("Decline", "काटें")}
            </button>
          </>
        )}
        {(call.mine || call.state === "talking") && (
          <button type="button" className={`${ui.button} ${ui.danger}`} disabled={busy} onClick={() => act("end")}>
            {t("End the call", "कॉल खत्म करें")}
          </button>
        )}
        {call.state === "talking" && (
          <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={() => agree(!agreed)}>
            {agreed
              ? t("Stop agreeing to recording", "रिकॉर्डिंग की सहमति वापस लें")
              : t("I agree to record", "मैं रिकॉर्डिंग के लिए सहमत हूँ")}
          </button>
        )}
      </div>
      {call.state === "talking" && (
        <p className={ui.help}>
          {t(
            "Recording starts only when both agree, and stays on your own devices.",
            "रिकॉर्डिंग तभी शुरू होती है जब दोनों सहमत हों, और आपके अपने उपकरणों पर रहती है।",
          )}
        </p>
      )}
      <Problem error={error} lang={lang} />
    </div>
  );
}
