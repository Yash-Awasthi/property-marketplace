/** What the header and the page do for somebody signed in: the number of notices, a restriction and calls. */
import { showBadge } from "@/lib/badge";
import { pick } from "@/lib/pick";
import { forgetWho } from "@/lib/signed-in";
import type { Language } from "@/lib/site";
import type { Me } from "@/lib/types";
import { keepWho, keptWho, type Who } from "@/lib/who";
import { atEnd, show } from "./with-react";

export function start(link: HTMLAnchorElement | null, lang: Language) {
  const t = pick(lang);

  /** An answer or nothing. The header works without one, so no fault is shown. */
  const ask = <T>(path: string): Promise<T | null> =>
    fetch(`/v1${path}`, { headers: { "accept-language": lang }, priority: "low" }).then(
      (reply) => (reply.ok ? (reply.json() as Promise<T>) : null),
      () => null,
    );

  async function account(link: HTMLAnchorElement) {
    // The page of notices marks all of them read, so a number there would be out of date at once.
    const here = location.pathname === `/${lang}/account`;
    const kept = keptWho();
    if (here) {
      forgetWho();
      showBadge(0);
    }
    if (kept) {
      if (!here) count(link, kept.unread);
      // Asked a moment ago, on the page before.
      if (kept.at > Date.now() - 20_000) return kept;
    }
    const [me, notices] = await Promise.all([
      ask<Me>("/me"),
      here ? null : ask<{ unread: number }>("/me/notifications"),
    ]);
    if (!here) count(link, notices?.unread ?? 0);
    if (!me) return null;
    const who: Who = { at: Date.now(), me, unread: notices?.unread ?? 0 };
    if (!here) keepWho(who);
    return who;
  }

  function count(link: HTMLAnchorElement, unread: number) {
    showBadge(unread);
    for (const old of link.querySelectorAll("[data-unread]")) old.remove();
    if (unread > 0) {
      const [count, words] = [document.createElement("span"), document.createElement("span")];
      count.className = link.dataset.count!;
      count.ariaHidden = "true";
      count.textContent = unread > 99 ? "99+" : String(unread);
      words.className = link.dataset.hidden!;
      words.textContent = t(`, ${unread} unread ${unread === 1 ? "notice" : "notices"}`, `, ${unread} बिना पढ़ी सूचनाएँ`);
      for (const part of [count, words]) part.dataset.unread = "";
      link.append(count, words);
    }
  }

  async function restrictions({ me }: Who) {
    if ("Notification" in window && Notification.permission === "granted") {
      void import("@/lib/push").then(({ keepPush }) => keepPush(me.id));
    }
    const mark = document.querySelector("[data-restriction]");
    if (me.status === "restricted" && mark) {
      const { RestrictionMark } = await import("@/components/restriction-mark");
      await show(mark, ({ createElement }) => createElement(RestrictionMark, { lang, restriction: me.restriction }));
    }
  }

  if (link) void account(link).then((who) => who && restrictions(who));
  const ring = () =>
    import("@/components/ringer").then(({ Ringer }) =>
      show(atEnd(), ({ createElement }) => createElement(Ringer, { lang })),
    );
  // Calls ring on whatever page is open. Where React runs anyway all of it is there at once, as calls start there too.
  // Elsewhere something light listens, and the server tells a ringing call again to whoever comes later.
  if (document.querySelector('astro-island[client="load"]')) void ring();
  else {
    void import("@/lib/live").then(({ connect }) => {
      const ear = connect({
        stays: true,
        onEvent: ({ type, data }) => {
          if (type !== "call.changed" || data.ended) return;
          ear.close();
          void ring();
        },
      });
    });
  }
}
