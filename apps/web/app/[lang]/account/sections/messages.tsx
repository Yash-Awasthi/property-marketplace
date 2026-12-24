"use client";

import { useEffect } from "react";
import { Badge, Waiting } from "@/components/forms";
import { Ringer } from "@/components/ringer";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import { dayTime, priceRange } from "@/lib/format";
import { connect } from "@/lib/live";
import { pick } from "@/lib/text";
import type { Conversation, Me } from "@/lib/types";
import type { SectionProps } from "../[[...path]]/page";

export function Messages({ lang }: SectionProps) {
  const t = pick(lang);
  const me = useLoad<Me>("/me");
  const { data, error, reload } = useLoad<{ items: Conversation[] }>("/conversations");
  useEffect(() => {
    const live = connect({ onEvent: (event) => event.type === "message.new" && reload() });
    return () => live.close();
  }, [reload]);
  return (
    <>
      <Ringer lang={lang} />
      <h1>{t("Messages", "संदेश")}</h1>
      <div className={ui.section}>
        {!(data && me.data) && <Waiting error={error ?? me.error} lang={lang} retry={reload} />}
        {data?.items.length === 0 && (
          <p>
            {t(
              "No chats yet. Open a property and contact one of its sellers.",
              "अभी कोई बातचीत नहीं। कोई संपत्ति खोलें और किसी विक्रेता से संपर्क करें।",
            )}
          </p>
        )}
        <ul className={ui.items}>
          {me.data &&
            data?.items.map((chat) => {
              const buying = chat.buyerId === me.data!.id;
              const unread = chat.lastSequence - (buying ? chat.buyerReadTo : chat.sellerReadTo);
              return (
                <li key={chat.id}>
                  <div className={`${ui.row} ${ui.between}`}>
                    <a href={`/${lang}/account/messages/${chat.id}`}>
                      <strong>{buying ? chat.sellerName : chat.buyerName}</strong>
                    </a>
                    {unread > 0 && chat.last?.senderId !== me.data!.id && (
                      <Badge tone="wait">{t(`${unread} new`, `${unread} नए`)}</Badge>
                    )}
                  </div>
                  {chat.last && <p>{chat.last.body}</p>}
                  <p className={ui.help}>
                    {chat.typedAddress}, {priceRange(chat.pricePaise, chat.pricePaise, lang, chat.intent === "rent")}
                    {chat.last && `. ${dayTime(chat.last.sentAt, lang)}`}
                  </p>
                </li>
              );
            })}
        </ul>
      </div>
    </>
  );
}
