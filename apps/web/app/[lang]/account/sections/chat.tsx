"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useKept, useLoad } from "@/components/use";
import { ApiError, api } from "@/lib/api";
import { priceRange } from "@/lib/format";
import { connect, type LiveMessage } from "@/lib/live";
import { pick } from "@/lib/text";
import type { Conversation, Me, Message } from "@/lib/types";
import type { SectionProps } from "../[[...path]]/page";
import { type CallEvent, CallPanel } from "./call";
import { Composer } from "./chat/composer";
import { MessageList, type Unsent } from "./chat/list";
import { VisitBox } from "./chat/visit-card";
import styles from "./chat.module.css";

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
        <MessageList
          lang={lang}
          list={list}
          loaded={loaded}
          oldest={oldest}
          showOlder={showOlder}
          messages={messages}
          myId={myId}
          otherName={otherName}
          otherRead={otherRead}
          unsent={unsent}
          send={send}
          setUnsent={setUnsent}
        />
        <Composer lang={lang} id={id} data={data} text={text} setText={setText} submit={submit} catchUp={catchUp} />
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
