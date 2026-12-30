"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { ApiError, api } from "@/lib/api";
import { leaving } from "@/lib/leaving";
import { type CallStart, connect, type LiveMessage, type Medium, setCallDesk, startCall } from "@/lib/live";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { Conversation } from "@/lib/types";
import styles from "./call.module.css";

interface Buttons {
  lang: Language;
  path: string;
  name: string;
  conversationId?: string;
  liveVideoCheckId?: string;
  media?: Medium[];
}

/** Starts a call. The ringer of the page takes it from there. */
export function CallButtons({ lang, media = ["browser_voice", "browser_video"], ...subject }: Buttons) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  const start = (medium: Medium) =>
    run(async () => {
      if (await startCall({ ...subject, medium })) return;
      throw new ApiError(0, { message: t("Not ready yet. Try again.", "अभी तैयार नहीं। फिर कोशिश करें।") });
    });
  return (
    <div className={ui.stack}>
      <div className={ui.row}>
        {media.map((medium) => (
          <button
            key={medium}
            type="button"
            className={`${ui.button} ${ui.quiet}`}
            disabled={busy}
            onClick={() => start(medium)}
          >
            {medium === "browser_voice" ? t("Call", "कॉल करें") : t("Video call", "वीडियो कॉल")}
          </button>
        ))}
      </div>
      <Problem error={error} lang={lang} />
      {error?.code === "IDENTITY_NEEDED" && (
        <a href={`/${lang}/account/settings#identity`}>{t("Check my identity", "मेरी पहचान जाँचें")}</a>
      )}
    </div>
  );
}

interface Props {
  lang: Language;
  conversationId: string;
  otherName: string;
  canCall: boolean;
}

/** The call buttons of a chat. */
export function CallPanel({ lang, conversationId, otherName, canCall }: Props) {
  const features = useLoad<{ maskedCalls?: boolean }>("/features");
  if (!canCall) return null;
  return (
    <>
      <CallButtons
        lang={lang}
        path={`/conversations/${conversationId}/calls`}
        name={otherName}
        conversationId={conversationId}
      />
      {features.data?.maskedCalls && <PhoneCall lang={lang} conversationId={conversationId} name={otherName} />}
    </>
  );
}

/** For somebody who does not have the site open. Both phones ring, and neither shows the other's number. */
function PhoneCall({ lang, conversationId, name }: { lang: Language; conversationId: string; name: string }) {
  const t = pick(lang);
  const [call, setCall] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { busy, error, run } = useAction();
  useEffect(() => {
    if (!call) return;
    const timer = setInterval(async () => {
      const now = await api<{ outcome: string; ended: boolean }>(`/calls/${call}`).catch(() => null);
      if (!now?.ended) return;
      setFailed(now.outcome === "failed");
      setCall(null);
    }, 4000);
    return () => clearInterval(timer);
  }, [call]);
  if (call) {
    return (
      <div className={ui.stack}>
        <p role="status">
          {t(
            `Your phone rings in a moment. Pick it up and we ring ${name}. Neither of you sees the other's number, and nothing is recorded.`,
            `आपका फ़ोन अभी बजेगा। उठाने पर हम ${name} को फ़ोन लगाएँगे। किसी को दूसरे का नंबर नहीं दिखता, और कुछ रिकॉर्ड नहीं होता।`,
          )}
        </p>
        <button
          type="button"
          className={`${ui.button} ${ui.quiet}`}
          disabled={busy}
          onClick={() =>
            run(async () => {
              await api(`/calls/${call}/end`, { method: "POST" }).catch((problem) => {
                // It is over already.
                if (!(problem instanceof ApiError && problem.code === "WRONG_STEP")) throw problem;
              });
              setCall(null);
            })
          }
        >
          {t("End the call", "कॉल खत्म करें")}
        </button>
        <Problem error={error} lang={lang} />
      </div>
    );
  }
  return (
    <div className={ui.stack}>
      <button
        type="button"
        className={`${ui.button} ${ui.quiet}`}
        disabled={busy}
        onClick={() =>
          run(async () => {
            setFailed(false);
            const { id } = await api<{ id: string }>(`/conversations/${conversationId}/phone-calls`, {
              method: "POST",
            });
            setCall(id);
          })
        }
      >
        {t("Call on the phone", "फ़ोन पर कॉल करें")}
      </button>
      {failed && (
        <p role="alert">{t("The call could not be made. Try again later.", "कॉल नहीं लग सकी। बाद में फिर कोशिश करें।")}</p>
      )}
      <Problem error={error} lang={lang} />
    </div>
  );
}

interface Current {
  /** Empty until the server has made the call. */
  id: string;
  medium: Medium;
  mine: boolean;
  /** This page is one of the two ends. A ringing call that nobody answered here is only shown. */
  taken: boolean;
  state: "ringing" | "talking";
  name: string;
  conversationId?: string;
  liveVideoCheckId?: string;
}

interface Signal {
  join?: boolean;
  again?: boolean;
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

/** Everything that belongs to one call and goes with it. */
const blank = () => ({
  stream: null as MediaStream | null,
  peer: null as RTCPeerConnection | null,
  making: null as Promise<RTCPeerConnection> | null,
  offered: false,
  relayAt: 0,
  early: [] as RTCIceCandidateInit[],
  parts: new Map<string, string[]>(),
  done: new Set<string>(),
  unsent: [] as object[],
  order: Promise.resolve(),
  lastTry: 0,
});
type Session = ReturnType<typeof blank>;

const ALIVE_MS = 15_000;
const RETRY_MS = 10_000;
const GIVE_UP_MS = 45_000;
/** The relay password lasts ten minutes. */
const RELAY_OLD_MS = 5 * 60_000;
const RELAY_RENEW_MS = 8 * 60_000;

/** A relay server hides each person's internet address. Without one the browsers connect directly. */
const servers = async (callId: string): Promise<RTCConfiguration> => {
  const { iceServers, relayOnly } = await api<{ iceServers: RTCIceServer[]; relayOnly: boolean }>(
    `/me/relay?callId=${callId}`,
  );
  return { iceServers, iceTransportPolicy: relayOnly ? "relay" : "all" };
};

const stop = (stream: MediaStream | null) => {
  for (const track of stream?.getTracks() ?? []) track.stop();
};

/** The one live connection for calls, the call itself and what is left to say after it. */
export function CallWindow({ lang }: { lang: Language }) {
  const t = pick(lang);
  const [call, setShown] = useState<Current | null>(null);
  const [link, setLink] = useState<"connecting" | "connected" | "reconnecting">("connecting");
  const [silent, setSilent] = useState(false);
  const [note, setNote] = useState("");
  const [again, setAgain] = useState<CallStart | null>(null);
  const [recording, setRecording] = useState(false);
  const [agreed, setAgreed] = useState(false);
  /** What comes from the other side. It can come after the recording was agreed. */
  const [other, setOther] = useState<MediaStream | null>(null);
  /** Recordings not saved yet. They exist only on this page, so only the person puts them away. */
  const [files, setFiles] = useState<string[]>([]);
  const { busy, error, run, clear } = useAction();
  const current = useRef<Current | null>(null);
  const session = useRef<Session>(blank());
  const live = useRef<ReturnType<typeof connect> | null>(null);
  const mine = useRef<HTMLVideoElement>(null);
  const theirs = useRef<HTMLVideoElement>(null);
  /** Takes another microphone into a running recording. */
  const rewire = useRef<((stream: MediaStream) => void) | null>(null);
  const chat = useLoad<Conversation>(call?.conversationId ? `/conversations/${call.conversationId}` : null);

  const setCall = useCallback((next: Current | null) => {
    current.current = next;
    setShown(next);
  }, []);

  /** Microphone and camera go off here, before anyone else is told. */
  const hangUp = useCallback(() => {
    const s = session.current;
    session.current = blank();
    stop(s.stream);
    s.peer?.close();
    setCall(null);
    setNote("");
    setLink("connecting");
    setSilent(false);
    setRecording(false);
    setAgreed(false);
    setOther(null);
  }, [setCall]);

  const post = (s: Session, callId: string, signal: object) => {
    const event = { type: "call.signal", callId, signal };
    if (!live.current?.send(event)) s.unsent.push(event);
  };

  const devices = async (medium: Medium) => {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: true, video: medium === "browser_video" });
    } catch (problem) {
      const none = problem instanceof DOMException && problem.name === "NotFoundError";
      throw new ApiError(0, {
        code: "NO_DEVICE",
        message: none
          ? t("No microphone or camera was found.", "कोई माइक या कैमरा नहीं मिला।")
          : t("The browser did not allow the microphone or camera.", "ब्राउज़र ने माइक या कैमरा की अनुमति नहीं दी।"),
      });
    }
  };

  const showMine = (stream: MediaStream) => {
    if (mine.current) mine.current.srcObject = stream;
  };

  const freshRelay = async (s: Session, callId: string, peer: RTCPeerConnection) => {
    if (Date.now() - s.relayAt < RELAY_OLD_MS) return;
    peer.setConfiguration(await servers(callId));
    s.relayAt = Date.now();
  };

  const peerFor = (s: Session, callId: string): Promise<RTCPeerConnection> => {
    s.making ??= (async () => {
      const relay = await servers(callId);
      if (s !== session.current || !s.stream) throw new Error("the call is over");
      s.relayAt = Date.now();
      const peer = new RTCPeerConnection(relay);
      for (const track of s.stream.getTracks()) peer.addTrack(track, s.stream);
      showMine(s.stream);
      peer.ontrack = ({ streams }) => {
        if (theirs.current) theirs.current.srcObject = streams[0]!;
        if (s === session.current) setOther(streams[0]!);
      };
      peer.onicecandidate = ({ candidate }) => {
        if (candidate && s === session.current) post(s, callId, { candidate: candidate.toJSON() });
      };
      peer.onconnectionstatechange = () => {
        if (s !== session.current) return;
        const state = peer.connectionState;
        if (state === "connected") setLink("connected");
        if (state === "disconnected" || state === "failed") setLink("reconnecting");
        if (state === "failed" && current.current?.mine) offer(s, callId, true).catch(() => {});
      };
      s.peer = peer;
      return peer;
    })().catch((problem) => {
      s.making = null;
      throw problem;
    });
    return s.making;
  };

  /** Only the caller makes offers, so two can never cross. */
  const offer = async (s: Session, callId: string, restart: boolean) => {
    s.offered = true;
    s.lastTry = Date.now();
    try {
      const peer = await peerFor(s, callId);
      if (restart) {
        await freshRelay(s, callId, peer).catch(() => {});
        peer.restartIce();
      }
      await peer.setLocalDescription();
      post(s, callId, { description: peer.localDescription });
    } catch (problem) {
      s.offered = false;
      throw problem;
    }
  };

  const talking = (now: Current) => {
    const s = session.current;
    if (now.state !== "talking") {
      s.lastTry = Date.now();
      setCall({ ...now, state: "talking" });
    }
    if (now.mine && !s.offered) offer(s, now.id, false).catch(() => {});
  };

  const take = async (s: Session, callId: string, value: Signal) => {
    const now = current.current;
    if (s !== session.current || !now) return;
    // The other side is ready, also when the news of the answer was missed.
    if (value.join) return now.mine ? talking(now) : undefined;
    if (value.again) return now.mine ? offer(s, callId, true) : undefined;
    if (value.description) {
      const peer = await peerFor(s, callId);
      const isOffer = value.description.type === "offer";
      if (!isOffer && peer.signalingState !== "have-local-offer") return;
      if (isOffer && peer.remoteDescription) await freshRelay(s, callId, peer).catch(() => {});
      await peer.setRemoteDescription(value.description);
      for (const candidate of s.early.splice(0)) await peer.addIceCandidate(candidate).catch(() => {});
      if (isOffer) {
        await peer.setLocalDescription();
        post(s, callId, { description: peer.localDescription });
      }
    } else if (value.candidate) {
      // One from before a restart may not fit any more.
      if (s.peer?.remoteDescription) await s.peer.addIceCandidate(value.candidate).catch(() => {});
      else s.early.push(value.candidate);
    }
  };

  const onEvent = ({ type, data }: LiveMessage) => {
    const s = session.current;
    const now = current.current;
    if (type === "session.ended") {
      hangUp();
      if (!leaving.now && /\/(account|staff|list)(\/|$)/.test(location.pathname)) location.assign(`/${lang}/sign-in`);
    } else if (type === "call.signal") {
      if (!now?.taken || data.callId !== now.id || s.done.has(data.batch)) return;
      const list = s.parts.get(data.batch) ?? [];
      list[data.part] = data.text;
      s.parts.set(data.batch, list);
      if (list.filter((text) => text !== undefined).length !== data.parts) return;
      s.parts.delete(data.batch);
      s.done.add(data.batch);
      const value = JSON.parse(list.join("")) as Signal;
      s.order = s.order.then(() => take(s, data.callId, value)).catch(() => {});
    } else if (type === "error") {
      if (now?.taken && now.id && ["NOT_FOUND", "WRONG_STEP"].includes(data.code)) hangUp();
    } else if (type === "call.changed" && data.callId) {
      if (data.outcome === "ringing") {
        if (now) return;
        setNote("");
        setAgain(null);
        clear();
        const { callId, medium, name, conversationId, liveVideoCheckId } = data;
        const incoming = { id: callId, medium, name, conversationId, liveVideoCheckId };
        setCall({ ...incoming, mine: false, taken: false, state: "ringing" });
      } else if (now?.id !== data.callId) return;
      else if (data.ended) ended(now!, data.outcome);
      else if (data.outcome === "answered") {
        // Answered in another tab: this one stops showing it.
        if (now!.taken) talking(now!);
        else hangUp();
      } else if ("recording" in data) setRecording(data.recording);
    }
  };

  const ended = (now: Current, outcome: string) => {
    hangUp();
    clear();
    if (outcome === "declined" && now.mine) setNote(t("They could not take the call.", "वे कॉल नहीं ले सके।"));
    if (outcome === "missed" && now.mine)
      setNote(t("No answer. We left them a notice.", "जवाब नहीं मिला। हमने उन्हें सूचना दे दी।"));
    if (outcome === "failed" && now.taken) lost(now);
  };

  const lost = (now: Current) => {
    setNote(t("The connection was lost.", "कनेक्शन टूट गया।"));
    if (!now.mine) return;
    const { medium, name, conversationId, liveVideoCheckId } = now;
    // Only a chat has a route to call again. Other calls are started where they belong.
    const path = `/conversations/${conversationId}/calls`;
    setAgain(conversationId ? { path, medium, name, conversationId, liveVideoCheckId } : null);
  };

  const reopened = () => {
    const now = current.current;
    const s = session.current;
    if (!now) return;
    // The server says it again if it still rings.
    if (!now.taken) return hangUp();
    if (!now.id) return;
    live.current?.send({ type: "call.alive", callId: now.id });
    live.current?.send({ type: "call.ready", callId: now.id });
    for (const event of s.unsent.splice(0)) live.current?.send(event);
    s.lastTry = 0;
  };

  /** A video check has one call at a time, so a start can give back one that is open already. */
  const standing = async (made: { id: string; startedBy?: string }) => {
    if (!made.startedBy) return "mine";
    const [me, { outcome, ended }] = await Promise.all([
      api<{ id: string }>("/me"),
      api<{ outcome: string; ended: boolean }>(`/calls/${made.id}`),
    ]);
    if (ended) return "over";
    if (outcome !== "ringing") return "elsewhere";
    return made.startedBy === me.id ? "mine" : "theirs";
  };

  const begin = async (start: CallStart) => {
    if (current.current) {
      throw new ApiError(0, { message: t("You are already on a call.", "आप पहले से एक कॉल पर हैं।") });
    }
    setNote("");
    setAgain(null);
    clear();
    const { path, ...subject } = start;
    const s = session.current;
    const starting: Current = { ...subject, id: "", mine: true, taken: true, state: "ringing" };
    setCall(starting);
    try {
      const stream = await devices(start.medium);
      if (s !== session.current) return stop(stream);
      s.stream = stream;
      showMine(stream);
      const made = await api<{ id: string; medium: Medium; startedBy?: string }>(path, {
        method: "POST",
        body: { medium: start.medium },
      });
      const whose = await standing(made);
      // Ended while the server was still making it. A call that others are on goes on.
      if (s !== session.current) {
        if (whose !== "mine") return;
        await api(`/calls/${made.id}/end`, { method: "POST", body: {} }).catch(() => {});
        return;
      }
      if (whose === "elsewhere") {
        throw new ApiError(0, {
          message: t(
            "This call is already open on another page or device. Go on there.",
            "यह कॉल पहले से किसी और पेज या डिवाइस पर चल रही है। वहीं जारी रखें।",
          ),
        });
      }
      if (whose === "over") {
        throw new ApiError(0, {
          message: t("That call has just ended. Try again.", "वह कॉल अभी खत्म हुई। फिर कोशिश करें।"),
        });
      }
      if (whose === "theirs") {
        // They were ringing first, so this page answers them.
        stop(stream);
        s.stream = null;
        setCall({ ...starting, id: made.id, medium: made.medium, mine: false, taken: false });
        return void (await answer());
      }
      setCall({ ...starting, id: made.id });
      live.current?.send({ type: "call.alive", callId: made.id });
    } catch (problem) {
      if (s === session.current) hangUp();
      throw problem;
    }
  };

  const answer = () =>
    run(async () => {
      const s = session.current;
      const now = current.current;
      if (!now || now.taken) return;
      const stream = await devices(now.medium);
      if (s !== session.current) return stop(stream);
      s.stream = stream;
      showMine(stream);
      setCall({ ...now, taken: true });
      try {
        await api(`/calls/${now.id}/answer`, { method: "POST", body: {} });
      } catch (problem) {
        if (s === session.current) {
          stop(stream);
          s.stream = null;
          setCall(now);
        }
        throw problem;
      }
      if (s !== session.current) return;
      s.lastTry = Date.now();
      setCall({ ...now, taken: true, state: "talking" });
      // If this fails, the next try from either side makes it again.
      await peerFor(s, now.id).catch(() => {});
      if (s !== session.current) return;
      post(s, now.id, { join: true });
      live.current?.send({ type: "call.ready", callId: now.id });
    });

  const finish = (action: "end" | "decline" | "fail") => {
    const now = current.current;
    hangUp();
    clear();
    if (now?.id) api(`/calls/${now.id}/${action}`, { method: "POST", body: {} }).catch(() => {});
    return now;
  };

  const retry = () =>
    run(async () => {
      const s = session.current;
      const now = current.current;
      if (!now) return;
      if (silent || s.stream?.getTracks().some((track) => track.readyState === "ended")) {
        const stream = await devices(now.medium);
        if (s !== session.current) return stop(stream);
        for (const sender of s.peer?.getSenders() ?? []) {
          await sender.replaceTrack(stream.getTracks().find((track) => track.kind === sender.track?.kind) ?? null);
        }
        stop(s.stream);
        s.stream = stream;
        showMine(stream);
        rewire.current?.(stream);
        setSilent(false);
      }
      if (now.mine) await offer(s, now.id, true).catch(() => {});
      else post(s, now.id, { again: true });
    });

  // The socket and the timers call into the newest render.
  const latest = useRef({ onEvent, reopened, begin, offer, lost, finish, hangUp });
  latest.current = { onEvent, reopened, begin, offer, lost, finish, hangUp };

  useEffect(() => {
    const connection = connect({
      stays: true,
      onEvent: (event) => latest.current.onEvent(event),
      onOpen: () => latest.current.reopened(),
    });
    live.current = connection;
    setCallDesk((start) => latest.current.begin(start));
    // Leaving ends a call this page takes part in. One that only rings goes on to the next page.
    const leave = () => {
      const now = current.current;
      if (!now?.taken) return;
      if (now.id) {
        const headers = { "content-type": "application/json", "idempotency-key": crypto.randomUUID() };
        fetch(`/v1/calls/${now.id}/end`, { method: "POST", headers, body: "{}", keepalive: true }).catch(() => {});
      }
      latest.current.hangUp();
    };
    const online = () => {
      session.current.lastTry = 0;
    };
    const alive = setInterval(() => {
      const now = current.current;
      if (now?.taken && now.id) connection.send({ type: "call.alive", callId: now.id });
    }, ALIVE_MS);
    window.addEventListener("pagehide", leave);
    window.addEventListener("online", online);
    return () => {
      leave();
      setCallDesk(null);
      clearInterval(alive);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("online", online);
      connection.close();
    };
  }, []);

  // Watches that the two stay connected and that sound arrives.
  const watched = call?.state === "talking" && call.taken ? call.id : "";
  useEffect(() => {
    if (!watched) return;
    let packets = 0;
    let quiet = 0;
    let lostAt = 0;
    const timer = setInterval(async () => {
      const s = session.current;
      const now = current.current;
      if (!now) return;
      if (s.peer?.connectionState === "connected") {
        lostAt = 0;
        let heard = 0;
        const stats = await s.peer.getStats().catch(() => null);
        stats?.forEach((entry) => {
          if (entry.type === "inbound-rtp" && entry.kind === "audio") heard += entry.packetsReceived ?? 0;
        });
        if (s !== session.current) return;
        quiet = heard > packets ? 0 : quiet + 1;
        packets = heard;
        const off = s.stream?.getAudioTracks().some((track) => track.readyState === "ended");
        setSilent(quiet >= 3 || Boolean(off));
        if (now.mine && Date.now() - s.relayAt > RELAY_RENEW_MS && Date.now() - s.lastTry > RETRY_MS) {
          latest.current.offer(s, now.id, true).catch(() => {});
        }
        return;
      }
      lostAt ||= Date.now();
      if (Date.now() - lostAt > GIVE_UP_MS) {
        latest.current.finish("fail");
        latest.current.lost(now);
      } else if (Date.now() - s.lastTry > RETRY_MS) {
        s.lastTry = Date.now();
        if (now.mine) latest.current.offer(s, now.id, s.offered).catch(() => {});
        else live.current?.send({ type: "call.ready", callId: now.id });
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [watched]);

  // A weak connection keeps the voice and gives up the picture.
  useEffect(() => {
    if (!watched || call?.medium !== "browser_video") return;
    let bad = 0;
    const timer = setInterval(async () => {
      const stats = await session.current.peer?.getStats().catch(() => undefined);
      let loss = 0;
      stats?.forEach((entry) => {
        if (entry.type === "remote-inbound-rtp") loss = Math.max(loss, entry.fractionLost ?? 0);
      });
      bad = loss > 0.12 ? bad + 1 : 0;
      if (bad < 3) return;
      for (const track of session.current.stream?.getVideoTracks() ?? []) track.enabled = false;
      setNote(
        t(
          "The connection is weak, so your picture is off. The voice goes on.",
          "कनेक्शन कमज़ोर है, इसलिए आपकी तस्वीर बंद है। आवाज़ जारी है।",
        ),
      );
      clearInterval(timer);
    }, 3000);
    return () => clearInterval(timer);
  }, [watched, call?.medium, t]);

  // Both agreed: each browser keeps its own copy. Nothing is stored on the server.
  useEffect(() => {
    const local = session.current.stream;
    if (!recording || !local || !other) return;
    const context = new AudioContext();
    const mix = context.createMediaStreamDestination();
    const wire = (stream: MediaStream) => {
      if (!stream.getAudioTracks().length) return null;
      const voice = context.createMediaStreamSource(stream);
      voice.connect(mix);
      return voice;
    };
    wire(other);
    let own = wire(local);
    rewire.current = (stream) => {
      own?.disconnect();
      own = wire(stream);
    };
    const recorder = new MediaRecorder(mix.stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = ({ data }) => chunks.push(data);
    recorder.onstop = () => {
      const file = URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType }));
      setFiles((old) => [...old, file]);
      void context.close();
    };
    recorder.start(1000);
    return () => {
      rewire.current = null;
      recorder.stop();
    };
  }, [recording, other]);

  const agree = (value: boolean) =>
    run(async () => {
      if (!call) return;
      const s = session.current;
      const reply = await api<{ recording: boolean }>(`/calls/${call.id}/recording-consent`, {
        method: "PUT",
        body: { agree: value },
      });
      // The call can end before the answer comes, and the next one starts without a yes.
      if (s !== session.current) return;
      setAgreed(value);
      setRecording(reply.recording);
    });

  const callAgain = () =>
    run(async () => {
      if (again) await begin(again);
    });

  const dismiss = () => {
    setNote("");
    setAgain(null);
    for (const file of files) URL.revokeObjectURL(file);
    setFiles([]);
    clear();
  };

  if (!call && !note && !files.length && !error) return null;
  const about = chat.data && chat.data.id === call?.conversationId ? chat.data : null;
  const answered = call?.state === "talking";
  const trouble =
    link === "connecting"
      ? t("Connecting…", "जुड़ रहा है…")
      : link === "reconnecting"
        ? t("Reconnecting…", "फिर से जुड़ रहा है…")
        : silent
          ? t("No sound found.", "कोई आवाज़ नहीं मिल रही।")
          : "";

  return (
    <section className={styles.window} aria-label={t("Call", "कॉल")}>
      {call && (
        <>
          <p role={call.taken ? "status" : "alert"}>
            <strong>
              {answered
                ? t(`On a call with ${call.name}`, `${call.name} से बात हो रही है`)
                : call.mine
                  ? t(`Calling ${call.name}`, `${call.name} को कॉल जा रही है`)
                  : t(`${call.name} is calling`, `${call.name} की कॉल आ रही है`)}
            </strong>{" "}
            {recording && t("Recording.", "रिकॉर्डिंग हो रही है।")}
          </p>
          {about && (
            <p className={ui.help}>
              <a href={`/${lang}/account/messages/${about.id}`}>{t("Chat", "बातचीत")}</a>:{" "}
              <a href={`/${lang}/property/${about.propertyId}`}>{about.typedAddress}</a>
            </p>
          )}
          {call.liveVideoCheckId && <p className={ui.help}>{t("Video check of land", "ज़मीन की वीडियो जाँच")}</p>}
          {answered && <p role="status">{trouble}</p>}
          <div className={styles.videos} hidden={!answered || call.medium !== "browser_video"}>
            {/* biome-ignore lint/a11y/useMediaCaption: a live conversation has no caption file */}
            <video ref={theirs} autoPlay playsInline />
            <video ref={mine} autoPlay playsInline muted />
          </div>
          <div className={ui.row}>
            {!call.mine && !answered && (
              <>
                <button type="button" className={ui.button} disabled={busy} onClick={answer}>
                  {t("Answer", "उठाएँ")}
                </button>
                <button type="button" className={`${ui.button} ${ui.danger}`} onClick={() => finish("decline")}>
                  {t("Decline", "काटें")}
                </button>
              </>
            )}
            {(call.mine || answered) && (
              <button type="button" className={`${ui.button} ${ui.danger}`} onClick={() => finish("end")}>
                {t("End the call", "कॉल खत्म करें")}
              </button>
            )}
            {answered && trouble && (
              <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={retry}>
                {t("Try again", "फिर कोशिश करें")}
              </button>
            )}
            {answered && call.conversationId && (
              <button
                type="button"
                className={`${ui.button} ${ui.quiet}`}
                disabled={busy}
                onClick={() => agree(!agreed)}
              >
                {agreed
                  ? t("Stop agreeing to recording", "रिकॉर्डिंग की सहमति वापस लें")
                  : t("I agree to record", "मैं रिकॉर्डिंग के लिए सहमत हूँ")}
              </button>
            )}
          </div>
          {answered && call.conversationId && (
            <p className={ui.help}>
              {t(
                "Recording starts only when both agree, and stays on your own devices.",
                "रिकॉर्डिंग तभी शुरू होती है जब दोनों सहमत हों, और आपके अपने डिवाइसों पर रहती है।",
              )}
            </p>
          )}
        </>
      )}
      {note && <p role="status">{note}</p>}
      {files.map((file, index) => (
        <a key={file} href={file} download="call.webm">
          {t("Save the recording on this device", "रिकॉर्डिंग इस डिवाइस पर सहेजें")}
          {files.length > 1 && ` (${index + 1})`}
        </a>
      ))}
      <Problem error={error} lang={lang} />
      {!call && (
        <div className={ui.row}>
          {again && (
            <button type="button" className={ui.button} disabled={busy} onClick={callAgain}>
              {t("Try again", "फिर कोशिश करें")}
            </button>
          )}
          <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={dismiss}>
            {t("Close", "बंद करें")}
          </button>
        </div>
      )}
    </section>
  );
}
