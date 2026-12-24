"use client";

import { useEffect } from "react";
import { Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { dayTime } from "@/lib/format";
import { pick } from "@/lib/text";
import type { Me } from "@/lib/types";
import type { SectionProps } from "../[[...path]]/page";

interface Notice {
  id: string;
  text: string;
  topic: string;
  data: Record<string, string | number>;
  createdAt: string;
  readAt: string | null;
}

function linkOf({ topic, data }: Notice): string {
  if (data.staff) return `staff/${data.staff}`;
  if (data.conversationId) return `account/messages/${data.conversationId}`;
  if (data.authorityId) return "account/requests";
  if (data.offerId) return `account/offers/${data.offerId}`;
  if (data.number) return `account/reports/${data.number}`;
  if (data.searchId) return "account/saved";
  return `account/${topic === "security" ? "settings" : topic === "visits" ? "visits" : "offers"}`;
}

export function Notices({ lang }: SectionProps) {
  const t = pick(lang);
  const me = useLoad<Me>("/me");
  const { data, error, reload } = useLoad<{ items: Notice[]; unread: number }>("/me/notifications");
  useEffect(() => {
    if (data?.unread) api("/me/notifications/read", { method: "POST", body: {} }).catch(() => {});
  }, [data?.unread]);
  const staff = me.data?.roles.some((role) => ["reviewer", "support", "admin"].includes(role));
  return (
    <>
      <h1>{me.data ? t(`Hello, ${me.data.name}`, `नमस्ते, ${me.data.name}`) : t("Notices", "सूचनाएँ")}</h1>
      <div className={`${ui.row} ${ui.section}`}>
        <a className={ui.button} href={`/${lang}/list`}>
          {t("List a property", "संपत्ति डालें")}
        </a>
        <a className={`${ui.button} ${ui.quiet}`} href={`/${lang}/search`}>
          {t("Search", "खोजें")}
        </a>
        {staff && (
          <a className={`${ui.button} ${ui.quiet}`} href={`/${lang}/staff`}>
            {t("Staff work", "कर्मचारी का काम")}
          </a>
        )}
      </div>
      <section className={ui.section}>
        <h2>{t("Notices", "सूचनाएँ")}</h2>
        {!data && <Waiting error={error} lang={lang} retry={reload} />}
        {data?.items.length === 0 && (
          <p>
            {t(
              "Nothing yet. News about your offers, visits and messages appears here.",
              "अभी कुछ नहीं। आपके प्रस्ताव, विज़िट और संदेश की खबर यहाँ आएगी।",
            )}
          </p>
        )}
        <ul className={ui.items}>
          {data?.items.map((item) => (
            <li key={item.id}>
              <a href={`/${lang}/${linkOf(item)}`}>{item.readAt ? item.text : <strong>{item.text}</strong>}</a>
              <p className={ui.help}>{dayTime(item.createdAt, lang)}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
