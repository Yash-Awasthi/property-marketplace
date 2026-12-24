"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { DocumentUpload } from "@/components/document-upload";
import { Badge, Problem, toneOf, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useKept, useLoad } from "@/components/use";
import { ApiError, api } from "@/lib/api";
import { day, dayTime, priceRange, time } from "@/lib/format";
import { connect, type LiveMessage } from "@/lib/live";
import type { Language } from "@/lib/site";
import { pick, statusName, WARNINGS } from "@/lib/text";
import type { Conversation, Me, Message } from "@/lib/types";
import type { SectionProps } from "../[[...path]]/page";
import { type CallEvent, CallPanel } from "./call";
import styles from "./chat.module.css";

interface Unsent {
  id: string;
  body: string;
  problem?: string;
}

export function Chat({ lang, id }: SectionProps) {
  const t = pick(lang);
  const me = useLoad<Me>("/me");
  const chat = useLoad<Conversation>(`/conversations/${id}`);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [connected, setConnected] = useState(false);
  const [readTo, setReadTo] = useState(0);
  const [text, setText] = useKept(`draft:${id}`, "");
  const [unsent, setUnsent] = useKept<Unsent[]>(`unsent:${id}`, []);
  const { error, run } = useAction();
  const onCall = useRef<(event: CallEvent) => void>(() => {});
  const last = useRef(0);
  const list = useRef<HTMLOListElement>(null);
  const live = useRef<ReturnType<typeof connect> | null>(null);
  const waiting = useRef(unsent);
  waiting.current = unsent;
  const myId = me.data?.id;
  const reloadChat = chat.reload;

  /** Asks for everything after the last message this page has, so nothing is missed. */
  const catchUp = useCallback(async () => {
    for (;;) {
      const { items } = await api<{ items: Message[] }>(`/conversations/${id}/messages?afterSequence=${last.current}`);
      setLoaded(true);
      if (!items.length) return;
      last.current = Math.max(last.current, items.at(-1)!.sequence);
      setMessages((old) => {
        const known = new Set(old.map((item) => item.id));
        return [...old, ...items.filter((item) => !known.has(item.id))].sort((a, b) => a.sequence - b.sequence);
      });
      setUnsent((old) => old.filter((item) => !items.some((message) => message.id === item.id)));
      if (items.length < 50) return;
    }
  }, [id, setUnsent]);

  const send = useCallback(
    async (message: Unsent) => {
      setUnsent((old) => old.map((item) => (item.id === message.id ? { id: item.id, body: item.body } : item)));
      const event = { type: "message.send", conversationId: id, message: { id: message.id, body: message.body } };
      if (live.current?.send(event)) return;
      try {
        await api(`/conversations/${id}/messages`, { method: "POST", body: event.message });
        await catchUp();
      } catch (problem) {
        if (!(problem instanceof ApiError)) throw problem;
        setUnsent((old) => old.map((item) => (item.id === message.id ? { ...item, problem: problem.message } : item)));
      }
    },
    [id, catchUp, setUnsent],
  );

  useEffect(() => {
    const onEvent = ({ type, data }: LiveMessage) => {
      if (type === "message.saved") catchUp().catch(() => {});
      else if (type === "message.new" && data.conversationId === id) catchUp().catch(() => {});
      else if (type === "conversation.read" && data.conversationId === id)
        setReadTo((old) => Math.max(old, data.readTo));
      else if (type === "visit.changed" && data.conversationId === id) reloadChat();
      else if (type === "call.changed" || type === "call.signal") {
        if (type === "call.changed" && data.conversationId === id && "permission" in data) reloadChat();
        onCall.current({ type, data });
      } else if (type === "error" && data.id) {
        setUnsent((old) => old.map((item) => (item.id === data.id ? { ...item, problem: data.message } : item)));
      } else if (type === "session.ended") location.assign(`/${lang}/sign-in`);
    };
    const connection = connect({
      onEvent,
      onState: setConnected,
      onOpen: () => {
        // Whatever was not confirmed goes again. The server keeps only one copy.
        for (const message of waiting.current) if (!message.problem) send(message);
        catchUp().catch(() => {});
        // Permissions and visits can change in the moment before this connection.
        reloadChat();
      },
    });
    live.current = connection;
    catchUp().catch(() => {});
    return () => connection.close();
  }, [id, lang, catchUp, send, reloadChat, setUnsent]);

  useEffect(() => {
    if (connected) return;
    const timer = setInterval(() => catchUp().catch(() => {}), 10_000);
    return () => clearInterval(timer);
  }, [connected, catchUp]);

  const oldest = messages[0]?.sequence ?? 1;
  const showOlder = () =>
    run(async () => {
      const { items } = await api<{ items: Message[] }>(`/conversations/${id}/messages?beforeSequence=${oldest}`);
      setMessages((old) => [...items, ...old]);
    });

  const newest = messages.at(-1)?.sequence ?? 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the list moves when something is added
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
    if (!newest) return;
    const seen = () => {
      if (document.visibilityState === "visible") {
        api(`/conversations/${id}/read`, { method: "PUT", body: { sequence: newest } }).catch(() => {});
      }
    };
    seen();
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [newest, unsent.length, id]);

  if (!chat.data || !me.data) return <Waiting error={chat.error ?? me.error} lang={lang} retry={chat.reload} />;
  const data = chat.data;
  const buying = data.buyerId === myId;
  const otherId = buying ? data.sellerId : data.buyerId;
  const otherName = buying ? data.sellerName : data.buyerName;
  const otherRead = Math.max(readTo, buying ? data.sellerReadTo : data.buyerReadTo);
  const iAllow = buying ? data.buyerAllowsCalls : data.sellerAllowsCalls;
  const theyAllow = buying ? data.sellerAllowsCalls : data.buyerAllowsCalls;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const body = text.trim();
    if (!body) return;
    const message = { id: crypto.randomUUID(), body };
    setUnsent((old) => [...old, message]);
    setText("");
    send(message);
  };
  const act = (path: string, method: "PUT" | "POST" | "DELETE", body?: object) =>
    run(async () => {
      await api(path, { method, body });
      chat.reload();
    });

  return (
    <div className={styles.layout}>
      <section className={styles.main} aria-label={t("Chat", "बातचीत")}>
        <header className={styles.head}>
          <h1>{otherName}</h1>
          <a href={`/${lang}/property/${data.propertyId}`}>
            {data.typedAddress}, {priceRange(data.pricePaise, data.pricePaise, lang, data.intent === "rent")}
          </a>
          {!connected && loaded && (
            <p className={ui.help} role="status">
              {t(
                "Connecting again. Messages are checked every 10 seconds.",
                "फिर से जुड़ रहा है। हर 10 सेकंड में संदेश देखे जा रहे हैं।",
              )}
            </p>
          )}
        </header>
        <CallPanel
          lang={lang}
          conversationId={id}
          myId={me.data.id}
          otherName={otherName}
          canCall={theyAllow && !data.blocked}
          events={onCall}
          send={(event) => live.current?.send(event) ?? false}
        />
        <ol ref={list} className={styles.messages} aria-live="polite">
          {!loaded && <li>{t("Loading", "लोड हो रहा है")}</li>}
          {oldest > 1 && (
            <li>
              <button type="button" className={styles.link} onClick={showOlder}>
                {t("Show older messages", "पुराने संदेश दिखाएँ")}
              </button>
            </li>
          )}
          {messages.map((message, index) => {
            const mine = message.senderId === myId;
            const newDay = day(message.sentAt, lang) !== (index ? day(messages[index - 1]!.sentAt, lang) : "");
            return (
              <li key={message.id} data-mine={mine} data-kind={message.kind}>
                {newDay && <p className={styles.day}>{day(message.sentAt, lang)}</p>}
                {message.warning && !mine && (
                  <div className={styles.warning} role="note">
                    <strong>{WARNINGS(lang, message.warning)}</strong>{" "}
                    <a href={`/${lang}/report?type=message&id=${message.id}`}>
                      {t("Report this message", "इस संदेश की शिकायत करें")}
                    </a>
                  </div>
                )}
                <div className={styles.bubble}>
                  <span className={ui.hidden}>{mine ? t("You:", "आप:") : `${otherName}:`} </span>
                  {message.body}
                  {message.details.documentId && <SharedFile lang={lang} id={message.details.documentId} />}
                  <small>
                    {time(message.sentAt, lang)}
                    {mine && (message.sequence <= otherRead ? t(", read", ", पढ़ा गया") : t(", sent", ", भेजा गया"))}
                  </small>
                </div>
              </li>
            );
          })}
          {unsent.map((message) => (
            <li key={message.id} data-mine="true">
              <div className={styles.bubble} data-unsent="true">
                {message.body}
                <small>{message.problem ?? t("sending", "भेजा जा रहा है")}</small>
              </div>
              {message.problem && (
                <div className={ui.row}>
                  <button type="button" className={styles.link} onClick={() => send(message)}>
                    {t("Try again", "फिर भेजें")}
                  </button>
                  <button
                    type="button"
                    className={styles.link}
                    onClick={() => setUnsent((old) => old.filter((item) => item.id !== message.id))}
                  >
                    {t("Remove", "हटाएँ")}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ol>
        <form className={styles.write} onSubmit={submit}>
          <label className={ui.hidden} htmlFor="message">
            {t("Message", "संदेश")}
          </label>
          <textarea
            id="message"
            rows={2}
            maxLength={4000}
            placeholder={t("Write a message", "संदेश लिखें")}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
            }}
          />
          <button type="submit" className={ui.button} disabled={!text.trim() || data.blocked}>
            {t("Send", "भेजें")}
          </button>
        </form>
        <details className={ui.stack}>
          <summary>{t("Send a photo or paper", "फ़ोटो या कागज़ भेजें")}</summary>
          <DocumentUpload
            lang={lang}
            kind="chat"
            label={t("Choose a file", "फ़ाइल चुनें")}
            help={t(
              "Only the two of you can open it. We remove the hidden position from photos.",
              "इसे केवल आप दोनों खोल सकते हैं। फ़ोटो से छिपी हुई जगह हम हटा देते हैं।",
            )}
            onUploaded={async (documentId, file) => {
              await api(`/conversations/${id}/messages`, {
                method: "POST",
                body: { id: crypto.randomUUID(), body: file.name.slice(-200), documentId },
              });
              await catchUp();
            }}
          />
        </details>
      </section>

      <aside className={styles.side}>
        <Problem error={error} lang={lang} />
        <VisitBox lang={lang} chat={data} myId={me.data.id} reload={chat.reload} />
        <section className={ui.stack}>
          <h2>{t("Calls", "कॉल")}</h2>
          <label className={ui.tick}>
            <input
              type="checkbox"
              checked={iAllow}
              onChange={(event) => act(`/conversations/${id}/call-permission`, "PUT", { allow: event.target.checked })}
            />
            <span>{t(`${otherName} may call me here`, `${otherName} मुझे यहाँ कॉल कर सकते हैं`)}</span>
          </label>
          <p className={ui.help}>
            {theyAllow
              ? t("They allow your calls. Numbers are never shown.", "उन्होंने कॉल की अनुमति दी है। नंबर कभी नहीं दिखते।")
              : t(
                  "They have not allowed calls yet. You can ask in the chat.",
                  "उन्होंने अभी कॉल की अनुमति नहीं दी। आप चैट में पूछ सकते हैं।",
                )}
          </p>
        </section>
        <section className={ui.stack}>
          <h2>{t("Safety", "सुरक्षा")}</h2>
          <button
            type="button"
            className={`${ui.button} ${ui.danger}`}
            onClick={() => act(`/me/blocks/${otherId}`, data.blocked ? "DELETE" : "PUT")}
          >
            {data.blocked
              ? t(`Unblock ${otherName}`, `${otherName} को अनब्लॉक करें`)
              : t(`Block ${otherName}`, `${otherName} को ब्लॉक करें`)}
          </button>
          <a href={`/${lang}/report?type=account&id=${otherId}`}>{t("Report this person", "इस व्यक्ति की शिकायत करें")}</a>
        </section>
      </aside>
    </div>
  );
}

/** The link is made when it is asked for, and lasts five minutes. */
function SharedFile({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const [url, setUrl] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  return (
    <span className={ui.stack}>
      {url ? (
        <a href={url} target="_blank" rel="noreferrer">
          {t("Open the file", "फ़ाइल खोलें")}
        </a>
      ) : (
        <button
          type="button"
          className={styles.link}
          disabled={busy}
          onClick={() =>
            run(async () => {
              const link = await api<{ url: string; seconds: number }>(`/documents/${id}/link`);
              setUrl(link.url);
              setTimeout(() => setUrl(null), link.seconds * 1000);
            })
          }
        >
          {t("Get the file", "फ़ाइल लें")}
        </button>
      )}
      {error && (
        <small role="status">
          {error.code === "NOT_FOUND"
            ? t("It is still being checked. Try again in a moment.", "इसकी जाँच चल रही है। थोड़ी देर में फिर कोशिश करें।")
            : error.message}
        </small>
      )}
    </span>
  );
}

const localTime = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

function VisitBox({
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
