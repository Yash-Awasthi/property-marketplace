"use client";

import { type MouseEvent, useState } from "react";
import { Problem, Waiting } from "@/components/forms";
import { Icon } from "@/components/icon";
import type { IconName } from "@/components/icon-names";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { dayTime } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { Me, Page } from "@/lib/types";
import styles from "../account.module.css";
import type { SectionProps } from "../section";
import { MoreButton } from "./more";

interface Notice {
  id: string;
  template: string;
  text: string;
  topic: string;
  data: Record<string, string | number>;
  createdAt: string;
  readAt: string | null;
}

function linkOf({ topic, template, data }: Notice): string {
  if (data.staff) return `staff/${data.staff}`;
  // The server names the page of the account that a newer kind of notice is about.
  if (data.page) return `account/${data.page}`;
  if (data.placeId) return `locality/${data.placeId}`;
  if (data.conversationId) return `account/messages/${data.conversationId}`;
  if (data.authorityId || data.saleReportId) return "account/requests";
  if (data.offerId) return `account/offers/${data.offerId}`;
  if (data.number) return `account/reports/${data.number}`;
  if (data.searchId) return "account/saved";
  if (template.startsWith("referral")) return "account/experts";
  return `account/${topic === "security" ? "settings" : topic === "visits" ? "visits" : "offers"}`;
}

const SIGNS: Record<string, IconName> = {
  security: "shield-check",
  messages: "chats-circle",
  visits: "calendar-check",
  offers: "house",
  alerts: "magnifying-glass",
  complaints: "flag",
};

const asksAvailability = ({ template, data }: Notice) =>
  (template === "availability_ask" || template === "confirm_available") && Boolean(data.offerId);

export function Notices({ lang }: SectionProps) {
  const t = pick(lang);
  const me = useLoad<Me>("/me");
  const { data, error, reload } = useLoad<Page<Notice> & { unread: number }>("/me/notifications");
  const [added, setAdded] = useState<Notice[]>([]);
  // Undefined until a further page was asked for.
  const [next, setNext] = useState<string | null>();
  const { busy, error: fault, run } = useAction();
  const staff = me.data?.roles.some((role) => ["reviewer", "support", "admin"].includes(role));
  const readAll = () =>
    run(async () => {
      await api("/me/notifications/read", { method: "POST", body: {} });
      fresh();
    });
  const fresh = () => {
    setAdded([]);
    setNext(undefined);
    reload();
  };
  const after = next === undefined ? data?.next : next;
  const more = () =>
    run(async () => {
      const page = await api<Page<Notice>>(`/me/notifications?after=${after}`);
      setAdded((old) => [...old, ...page.items]);
      setNext(page.next);
    });
  return (
    <>
      <h1>{me.data ? t(`Hello, ${me.data.name}`, `नमस्ते, ${me.data.name}`) : t("Notices", "सूचनाएँ")}</h1>
      <div className={ui.row} style={{ marginTop: 24 }}>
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
        <div className={`${ui.row} ${ui.between}`}>
          <h2>{t("Notices", "सूचनाएँ")}</h2>
          {Boolean(data?.unread) && (
            <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={readAll}>
              {t("Mark all as read", "सभी को पढ़ा हुआ करें")}
            </button>
          )}
        </div>
        <Problem error={fault} lang={lang} />
        {!data && <Waiting error={error} lang={lang} retry={reload} />}
        {data?.items.length === 0 && (
          <p>
            {t(
              "Nothing yet. News about your offers, visits and messages appears here.",
              "अभी कुछ नहीं। आपके प्रस्ताव, विज़िट और संदेश की खबर यहाँ आएगी।",
            )}
          </p>
        )}
        <ul className={`${ui.items} ${styles.rows}`}>
          {[...(data?.items ?? []), ...added].map((item) => (
            <NoticeRow key={item.id} lang={lang} item={item} changed={fresh} />
          ))}
        </ul>
        {after && <MoreButton lang={lang} busy={busy} onClick={more} />}
      </section>
    </>
  );
}

function NoticeRow({ lang, item, changed }: { lang: Language; item: Notice; changed: () => void }) {
  const t = pick(lang);
  const href = `/${lang}/${linkOf(item)}`;
  const [confirmed, setConfirmed] = useState(false);
  const { busy, error, run } = useAction();
  const markRead = () => api(`/me/notifications/${item.id}/read`, { method: "POST", body: {} }).catch(() => {});
  const open = async (event: MouseEvent) => {
    if (item.readAt) return;
    // Opened in a new tab: this page stays, so nothing has to wait.
    if (event.ctrlKey || event.metaKey || event.shiftKey) {
      void markRead().then(changed);
      return;
    }
    // Leaving the page at once could cut off the request.
    event.preventDefault();
    await markRead();
    location.assign(href);
  };
  const confirm = () =>
    run(async () => {
      await api(`/offers/${item.data.offerId}/confirm-availability`, { method: "POST", body: {} });
      setConfirmed(true);
      await markRead();
      changed();
    });
  return (
    <li>
      <span className={styles.sign} data-new={!item.readAt || undefined}>
        <Icon name={SIGNS[item.topic] ?? "bell"} />
      </span>
      <a href={href} onClick={open}>
        {item.readAt ? item.text : <strong>{item.text}</strong>}
      </a>
      <p className={ui.help}>{dayTime(item.createdAt, lang)}</p>
      <Problem error={error} lang={lang} />
      {asksAvailability(item) &&
        (confirmed ? (
          <p role="status">{t("Confirmed.", "पुष्टि हो गई।")}</p>
        ) : (
          <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={confirm}>
            {t("Yes, still available", "हाँ, अभी उपलब्ध है")}
          </button>
        ))}
    </li>
  );
}
