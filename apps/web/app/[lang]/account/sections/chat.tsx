"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Problem, Waiting } from "@/components/forms";
import { Icon } from "@/components/icon";
import ui from "@/components/ui.module.css";
import { useAction, useKept, useLoad } from "@/components/use";
import { ApiError, api } from "@/lib/api";
import { priceRange } from "@/lib/format";
import { leaving } from "@/lib/leaving";
import { connect, type LiveMessage } from "@/lib/live";
import { pick } from "@/lib/pick";
import type { Conversation, Me, Message } from "@/lib/types";
import type { SectionProps } from "../section";
import { CallPanel } from "./call";
import { Composer } from "./chat/composer";
import { type Held, HeldMessages } from "./chat/held";
import { MessageList, type Unsent } from "./chat/list";
import { VisitBox } from "./chat/visit-card";
import styles from "./chat.module.css";

export function Chat({ lang, id }: SectionProps) {
  const t = pick(lang);
  const me = useLoad<Me>("/me");
  const chat = useLoad<Conversation>(`/conversations/${id}`);
  const held = useLoad<{ items: Held[] }>(`/conversations/${id}/held`);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [connected, setConnected] = useState(false);
  const [readTo, setReadTo] = useState(0);
  const [text, setText] = useKept(`draft:${id}`, "");
  const [unsent, setUnsent] = useKept<Unsent[]>(`unsent:${id}`, []);
  const { busy, error, run } = useAction();
  // The other person can have blocked this one, which only a refused message tells.
  const [stopped, setStopped] = useState(false);
  const [asked, setAsked] = useState<boolean>();
  const last = useRef(0);
  const list = useRef<HTMLOListElement>(null);
  const live = useRef<ReturnType<typeof connect> | null>(null);
  const waiting = useRef(unsent);
  waiting.current = unsent;
  const myId = me.data?.id;
  const reloadChat = chat.reload;
  const reloadHeld = held.reload;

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

  /** The server has the message, delivered or kept back. */
  const settled = useCallback(
    (saved: { id: string; held?: string }) => {
      setStopped(false);
      if (!saved.held) return;
      setUnsent((old) => old.filter((item) => item.id !== saved.id));
      reloadHeld();
    },
    [reloadHeld, setUnsent],
  );

  /** The message stays on the page with the reason, and a button to send it again. */
  const fail = useCallback(
    (messageId: string, code: string, reason: string) => {
      if (code === "BLOCKED") setStopped(true);
      if (code === "WRONG_STEP") reloadChat();
      const problem =
        code === "WRONG_STEP" ? pick(lang)("Not sent. This chat is closed.", "नहीं भेजा गया। यह बातचीत बंद है।") : reason;
      const retry = code === "OFFLINE";
      setUnsent((old) => old.map((item) => (item.id === messageId ? { ...item, problem, retry } : item)));
    },
    [lang, reloadChat, setUnsent],
  );

  const send = useCallback(
    async ({ id: messageId, body, documentId }: Unsent) => {
      const message = { id: messageId, body, documentId };
      setUnsent((old) => old.map((item) => (item.id === messageId ? message : item)));
      if (live.current?.send({ type: "message.send", conversationId: id, message })) return;
      try {
        settled(
          await api<{ id: string; held?: string }>(`/conversations/${id}/messages`, { method: "POST", body: message }),
        );
        // It is saved. If the list cannot be read now, the next look finds it.
        await catchUp().catch(() => {});
      } catch (problem) {
        if (!(problem instanceof ApiError)) throw problem;
        fail(messageId, problem.code, problem.message);
      }
    },
    [id, catchUp, fail, settled, setUnsent],
  );

  // A message with no answer must not say "sending" for ever.
  useEffect(() => {
    const ids = unsent.filter((item) => !item.problem).map((item) => item.id);
    if (!ids.length) return;
    const problem = pick(lang)("Not sent yet.", "अभी नहीं भेजा गया।");
    const timer = setTimeout(() => {
      setUnsent((old) =>
        old.map((item) => (ids.includes(item.id) && !item.problem ? { ...item, problem, retry: true } : item)),
      );
    }, 15_000);
    return () => clearTimeout(timer);
  }, [unsent, lang, setUnsent]);

  useEffect(() => {
    const onEvent = ({ type, data }: LiveMessage) => {
      if (type === "message.saved") {
        settled(data);
        catchUp().catch(() => {});
      } else if (type === "message.new" && data.conversationId === id) catchUp().catch(() => {});
      else if (type === "conversation.read" && data.conversationId === id)
        setReadTo((old) => Math.max(old, data.readTo));
      else if (type === "visit.changed" && data.conversationId === id) reloadChat();
      else if (type === "call.changed" && data.conversationId === id && "permission" in data) reloadChat();
      else if (type === "error" && data.id) fail(data.id, data.code, data.message);
      else if (type === "session.ended" && !leaving.now) location.assign(`/${lang}/sign-in`);
    };
    const connection = connect({
      onEvent,
      onState: setConnected,
      onOpen: () => {
        // Whatever was not confirmed goes again. The server keeps only one copy.
        for (const message of waiting.current) if (!message.problem || message.retry) void send(message);
        catchUp().catch(() => {});
        // Permissions and visits can change in the moment before this connection.
        reloadChat();
      },
    });
    live.current = connection;
    catchUp().catch(() => {});
    return () => connection.close();
  }, [id, lang, catchUp, send, fail, settled, reloadChat]);

  useEffect(() => {
    if (connected) return;
    const timer = setInterval(() => catchUp().catch(() => {}), 10_000);
    return () => clearInterval(timer);
  }, [connected, catchUp]);

  const oldest = messages[0]?.sequence ?? 1;
  const showOlder = () =>
    run(async () => {
      const { items } = await api<{ items: Message[] }>(`/conversations/${id}/messages?beforeSequence=${oldest}`);
      setMessages((old) => [...items.filter((item) => !old.some((known) => known.id === item.id)), ...old]);
    });

  const newest = messages.at(-1)?.sequence ?? 0;
  const [away, setAway] = useState(false);
  const toEnd = useCallback((smooth = false) => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: smooth ? "smooth" : "instant" });
  }, []);
  const mineLast = messages.at(-1)?.senderId === myId;
  // Who reads further up stays there, and a button says that there is more.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the list moves when something is added
  useEffect(() => {
    if (!away || mineLast || unsent.length) toEnd();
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

  if (!chat.data || !me.data) {
    const retry = () => {
      chat.reload();
      me.reload();
    };
    return <Waiting error={chat.error ?? me.error} lang={lang} retry={retry} />;
  }
  const data = chat.data;
  const buying = data.buyerId === myId;
  /** Another person of the office is the seller of this chat. Calls are between the buyer and them. */
  const helping = !buying && data.sellerId !== myId;
  const otherId = buying ? data.sellerId : data.buyerId;
  const otherName = buying ? data.sellerName : data.buyerName;
  const otherRead = Math.max(readTo, buying ? data.sellerReadTo : data.buyerReadTo);
  const iAllow = buying ? data.buyerAllowsCalls : data.sellerAllowsCalls;
  const theyAllow = buying ? data.sellerAllowsCalls : data.buyerAllowsCalls;

  const closed = Boolean(data.closedAt);
  // The chat does not say what the seller asks of callers, so the last notice about it does.
  const askedBefore = messages
    .filter((message) => message.senderId !== data.buyerId)
    .map((message) => (message.details as { identityForCalls?: boolean }).identityForCalls)
    .findLast((value) => value !== undefined);
  const asksIdentity = asked ?? askedBefore ?? false;

  const queue = (message: Unsent) => {
    setUnsent((old) => [...old, message]);
    void send(message);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const body = text.trim();
    if (!body || data.blocked) return;
    queue({ id: crypto.randomUUID(), body });
    setText("");
  };
  const askIdentity = (identityNeeded: boolean) =>
    run(async () => {
      await api(`/conversations/${id}/call-permission`, {
        method: "PUT",
        body: { allow: iAllow, identityNeeded },
      });
      setAsked(identityNeeded);
      await catchUp();
    });
  const act = (path: string, method: "PUT" | "POST" | "DELETE", body?: object) =>
    run(async () => {
      await api(path, { method, body });
      chat.reload();
    });

  return (
    <div className={styles.layout}>
      <section className={styles.main} aria-label={t("Chat", "बातचीत")}>
        <div className={styles.card}>
          <header className={styles.head}>
            <a className={styles.back} href={`/${lang}/account/messages`} title={t("All messages", "सभी संदेश")}>
              <Icon name="arrow-left" size={22} />
              <span className={ui.hidden}>{t("All messages", "सभी संदेश")}</span>
            </a>
            <span className={styles.face} aria-hidden="true">
              {Array.from(otherName.trim())[0]}
            </span>
            <div>
              <h1>{otherName}</h1>
              {buying && data.office && <p>{data.office}</p>}
              {helping && (
                <p className={ui.help}>
                  {t(
                    `${data.sellerName} answers this buyer. You write as a colleague, with your own name.`,
                    `इस खरीदार को ${data.sellerName} जवाब देते हैं। आप सहकर्मी के रूप में, अपने नाम से लिखते हैं।`,
                  )}
                </p>
              )}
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
            </div>
          </header>
          <CallPanel
            lang={lang}
            conversationId={id}
            otherName={otherName}
            canCall={theyAllow && !data.blocked && !closed && !helping}
          />
          <div className={styles.scroll}>
            <MessageList
              lang={lang}
              list={list}
              loaded={loaded}
              oldest={oldest}
              showOlder={showOlder}
              messages={messages}
              myId={myId}
              buyerId={data.buyerId}
              otherRead={otherRead}
              unsent={unsent}
              send={send}
              setUnsent={setUnsent}
              onScroll={({ currentTarget: at }) => setAway(at.scrollHeight - at.scrollTop - at.clientHeight > 160)}
            />
            {away && (
              <button type="button" className={styles.down} onClick={() => toEnd(true)}>
                <Icon name="arrow-down" size={20} />
                <span className={ui.hidden}>{t("To the newest message", "सबसे नए संदेश पर जाएँ")}</span>
              </button>
            )}
          </div>
          <HeldMessages
            lang={lang}
            items={(held.data?.items ?? []).filter((item) => !messages.some((message) => message.id === item.id))}
            edit={setText}
            reload={held.reload}
          />
          {(data.blocked || stopped) && (
            <p className={ui.note} role="status">
              {t(
                "Messages, calls and visits are stopped between the two of you. You can still read this chat.",
                "आप दोनों के बीच संदेश, कॉल और विज़िट रोक दिए गए हैं। आप यह बातचीत अब भी पढ़ सकते हैं।",
              )}
            </p>
          )}
          {closed ? (
            <p className={ui.note}>
              {t(
                "This chat is closed, because the offer ended and nothing was written for a long time. You can still read it.",
                "यह बातचीत बंद है, क्योंकि प्रस्ताव खत्म हो गया और लंबे समय से कुछ नहीं लिखा गया। आप इसे अब भी पढ़ सकते हैं।",
              )}{" "}
              <a href={`/${lang}/property/${data.propertyId}`}>{t("See the property", "संपत्ति देखें")}</a>
            </p>
          ) : (
            <Composer
              lang={lang}
              data={data}
              text={text}
              setText={setText}
              submit={submit}
              sendFile={(documentId, name) => queue({ id: crypto.randomUUID(), body: name, documentId })}
            />
          )}
        </div>
      </section>

      <aside className={styles.side}>
        <Problem error={error} lang={lang} />
        <VisitBox lang={lang} chat={data} myId={me.data.id} reload={chat.reload} />
        {!closed && !helping && (
          <section className={ui.stack}>
            <h2>{t("Calls", "कॉल")}</h2>
            <label className={ui.tick}>
              <input
                type="checkbox"
                checked={iAllow}
                disabled={busy}
                onChange={(event) =>
                  act(`/conversations/${id}/call-permission`, "PUT", { allow: event.target.checked })
                }
              />
              <span>{t(`${otherName} may call me here`, `${otherName} मुझे यहाँ कॉल कर सकते हैं`)}</span>
            </label>
            {!buying && (
              <label className={ui.tick}>
                <input
                  type="checkbox"
                  checked={asksIdentity}
                  disabled={busy}
                  onChange={(event) => askIdentity(event.target.checked)}
                />
                <span>{t("Only callers with an identity check", "केवल वे लोग जिनकी पहचान जाँची गई है")}</span>
              </label>
            )}
            <p className={ui.help}>
              {theyAllow
                ? t("They allow your calls.", "उन्होंने कॉल की अनुमति दी है।")
                : t(
                    "They have not allowed calls yet. You can ask in the chat.",
                    "उन्होंने अभी कॉल की अनुमति नहीं दी। आप बातचीत में पूछ सकते हैं।",
                  )}{" "}
              {t("A call here does not show phone numbers.", "यहाँ की कॉल में फ़ोन नंबर नहीं दिखते।")}
            </p>
            <p className={ui.help}>
              {iAllow && theyAllow
                ? t(
                    "You both allow calls, so quiet hours do not stop calls between you.",
                    "आप दोनों ने कॉल की अनुमति दी है, इसलिए शांत समय आपके बीच की कॉल नहीं रोकता।",
                  )
                : t(
                    "A call can be refused during the other person's quiet hours. That ends once you both allow calls here.",
                    "दूसरे व्यक्ति के शांत समय में कॉल रुक सकती है। दोनों के अनुमति देने पर ऐसा नहीं होता।",
                  )}
            </p>
          </section>
        )}
        <section className={ui.stack}>
          <h2>{t("Safety", "सुरक्षा")}</h2>
          <button
            type="button"
            className={`${ui.button} ${ui.danger}`}
            disabled={busy}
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
