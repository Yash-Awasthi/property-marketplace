"use client";

import { type FormEvent, useEffect, useState } from "react";
import { Badge, Problem, Waiting } from "@/components/forms";
import { Nothing } from "@/components/nothing";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { dayTime, priceRange } from "@/lib/format";
import { connect } from "@/lib/live";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { Conversation, Me } from "@/lib/types";
import styles from "../account.module.css";
import type { SectionProps } from "../section";

interface ChatPage {
  items: Conversation[];
  next: string | null;
}

/** One entry for each chat, the newest copy, in the order of the server. */
function merge(old: Conversation[], fresh: Conversation[]) {
  const byId = new Map([...old, ...fresh].map((chat) => [chat.id, chat]));
  const at = (chat: Conversation) => chat.lastMessageAt ?? "";
  return [...byId.values()].sort((a, b) => at(b).localeCompare(at(a)) || a.id.localeCompare(b.id));
}

export function Messages({ lang }: SectionProps) {
  const t = pick(lang);
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [state, setState] = useState("");
  const [news, setNews] = useState(0);
  useEffect(() => {
    const more = () => setNews((value) => value + 1);
    const live = connect({ onOpen: (_, again) => again && more(), onEvent: (e) => e.type === "message.new" && more() });
    return () => live.close();
  }, []);
  const query = new URLSearchParams({ limit: "50", ...(state && { state }), ...(q && { q }) }).toString();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setQ(typed.trim());
  };
  return (
    <>
      <h1>{t("Messages", "संदेश")}</h1>
      <div className={ui.section}>
        <p>
          <a href={`/${lang}/account/leads`}>
            {t("Selling? See who waits for your answer", "बेच रहे हैं? देखें कौन आपके जवाब का इंतज़ार कर रहा है")}
          </a>
        </p>
        <search>
          <form className={styles.filters} onSubmit={submit}>
            <div className={styles.find}>
              <input
                className={ui.input}
                type="search"
                enterKeyHint="search"
                maxLength={80}
                aria-label={t("Name of the other person", "दूसरे व्यक्ति का नाम")}
                placeholder={t("Name of the other person", "दूसरे व्यक्ति का नाम")}
                value={typed}
                onChange={(event) => {
                  setTyped(event.target.value);
                  if (!event.target.value) setQ("");
                }}
              />
              <button type="submit" className={`${ui.button} ${ui.quiet}`}>
                {t("Search", "खोजें")}
              </button>
            </div>
            <select
              className={ui.input}
              aria-label={t("Which chats", "कौन सी बातचीत")}
              value={state}
              onChange={(event) => setState(event.target.value)}
            >
              <option value="">{t("All chats", "सभी बातचीत")}</option>
              <option value="open">{t("Open chats", "खुली बातचीत")}</option>
              <option value="closed">{t("Closed chats", "बंद बातचीत")}</option>
            </select>
          </form>
        </search>
        <ChatList key={query} lang={lang} query={query} filtered={Boolean(q || state)} news={news} />
      </div>
    </>
  );
}

function ChatList({ lang, query, filtered, news }: { lang: Language; query: string; filtered: boolean; news: number }) {
  const t = pick(lang);
  const me = useLoad<Me>("/me");
  const first = useLoad<ChatPage>(`/conversations?${query}`);
  const [seen, setSeen] = useState<Conversation[]>([]);
  // Undefined until a further page was asked for.
  const [next, setNext] = useState<string | null>();
  const { busy, error, run } = useAction();
  const { reload } = first;
  useEffect(() => {
    if (news) reload();
  }, [news, reload]);
  useEffect(() => {
    const fresh = first.data?.items;
    if (fresh) setSeen((old) => merge(old, fresh));
  }, [first.data]);

  if (!(first.data && me.data)) {
    const retry = () => {
      reload();
      me.reload();
    };
    return <Waiting error={first.error ?? me.error} lang={lang} retry={retry} />;
  }
  const myId = me.data.id;
  const chats = merge(seen, first.data.items);
  const after = next === undefined ? first.data.next : next;
  const more = () =>
    run(async () => {
      const page = await api<ChatPage>(`/conversations?${query}&after=${encodeURIComponent(after!)}`);
      setSeen((old) => merge(old, page.items));
      setNext(page.next);
    });

  return (
    <>
      {chats.length === 0 && (
        <Nothing>
          <p>
            {filtered
              ? t("No chat matches. Change the name or the filter.", "कोई बातचीत नहीं मिली। नाम या फ़िल्टर बदलें।")
              : t(
                  "No chats yet. Open a property and contact one of its sellers.",
                  "अभी कोई बातचीत नहीं। कोई संपत्ति खोलें और किसी विक्रेता से संपर्क करें।",
                )}
          </p>
        </Nothing>
      )}
      <ul className={`${ui.items} ${styles.rows}`}>
        {chats.map((chat) => {
          const buying = chat.buyerId === myId;
          const unread = chat.lastSequence - (buying ? chat.buyerReadTo : chat.sellerReadTo);
          const name = buying ? chat.sellerName : chat.buyerName;
          const fresh = unread > 0 && (chat.last?.senderId === chat.buyerId) !== buying;
          return (
            <li key={chat.id}>
              <span className={styles.sign} data-new={fresh || undefined} aria-hidden="true">
                {Array.from(name)[0]}
              </span>
              <div className={`${ui.row} ${ui.between}`}>
                <a href={`/${lang}/account/messages/${chat.id}`}>
                  <strong>{name}</strong>
                </a>
                {chat.closedAt && <Badge>{t("Closed", "बंद")}</Badge>}
                {fresh && <Badge tone="wait">{t(`${unread} new`, `${unread} नए`)}</Badge>}
              </div>
              {!buying && chat.sellerId !== myId && (
                <p className={ui.help}>{t(`Answered by ${chat.sellerName}`, `जवाब देते हैं: ${chat.sellerName}`)}</p>
              )}
              {chat.last && <p className={styles.preview}>{chat.last.body}</p>}
              <p className={ui.help}>
                {chat.typedAddress}, {priceRange(chat.pricePaise, chat.pricePaise, lang, chat.intent === "rent")}
                {chat.last && `. ${dayTime(chat.last.sentAt, lang)}`}
              </p>
            </li>
          );
        })}
      </ul>
      <Problem error={error} lang={lang} />
      {after && (
        <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={more}>
          {t("Show more chats", "और बातचीत दिखाएँ")}
        </button>
      )}
    </>
  );
}
