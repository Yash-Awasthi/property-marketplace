/** What every page does in the browser, without React: the header, faults, calls and the hint to install. */

import { reportFault } from "@/lib/page-fault";
import { pick } from "@/lib/pick";
import { looksSignedIn } from "@/lib/signed-in";
import type { Language } from "@/lib/site";
import type { Me } from "@/lib/types";
import { INSTALL_LATER, USEFUL_ACT } from "@/lib/useful";

addEventListener("error", (event) => reportFault(event.error));
addEventListener("unhandledrejection", (event) => reportFault(event.reason));

const lang = (document.documentElement.lang === "hi" ? "hi" : "en") as Language;
const t = pick(lang);
const signedIn = looksSignedIn();

/** An answer or nothing. The header works without one, so no fault is shown. */
const ask = <T>(path: string): Promise<T | null> =>
  fetch(`/v1${path}`, { headers: { "accept-language": lang } }).then(
    (reply) => (reply.ok ? (reply.json() as Promise<T>) : null),
    () => null,
  );

/** Shows a part that needs React in a place of its own, which loads only now. */
async function show(holder: Element, part: (react: typeof import("react")) => unknown) {
  const [react, { createRoot }] = await Promise.all([import("react"), import("react-dom/client")]);
  createRoot(holder).render(part(react) as never);
}
const atEnd = () => document.body.appendChild(document.createElement("div"));

/**
 * The same address in the other language. Filters and the part of the page can change after loading,
 * so they are read again each time the link is about to be used.
 */
for (const link of document.querySelectorAll<HTMLAnchorElement>("a[data-other-language]")) {
  const point = () => {
    link.href = `/${link.lang}${location.pathname.replace(/^\/(en|hi)(?=\/|$)/, "")}${location.search}${location.hash}`;
  };
  point();
  for (const event of ["pointerdown", "focus", "click", "contextmenu"]) link.addEventListener(event, point);
}

const opinion = document.querySelector<HTMLAnchorElement>("footer a[href$='/feedback']");
if (opinion && location.pathname !== opinion.pathname) opinion.search = `from=${encodeURIComponent(location.pathname)}`;

/** Open menus of the header close when the person goes on elsewhere or presses Escape. */
const menus = [...document.querySelectorAll<HTMLDetailsElement>("details[data-menu]")];
addEventListener("click", ({ target }) => {
  for (const menu of menus) if (menu.open && !menu.contains(target as Node)) menu.open = false;
});
addEventListener("keydown", ({ key }) => {
  if (key !== "Escape") return;
  // The inner one of two open menus closes first.
  const menu = menus.findLast((one) => one.open);
  if (!menu) return;
  menu.open = false;
  menu.querySelector("summary")?.focus();
});
for (const link of document.querySelectorAll<HTMLAnchorElement>("nav[data-bar] a")) {
  if (link.pathname === location.pathname) link.ariaCurrent = "page";
}

/** The photo of a card grows into the one on the page it opens, and shrinks back on the way back. */
let grown: HTMLElement | undefined;
document.addEventListener("click", ({ target }) => {
  const link = (target as Element).closest?.("[data-card] > a");
  if (!link) return;
  if (grown) grown.style.viewTransitionName = "";
  document.documentElement.dataset.leaving = "";
  grown = link.querySelector<HTMLElement>("[data-photo]")!;
  grown.style.viewTransitionName = "photo";
});
/** The button stands on every card. What it opens is loaded once a finger or the pointer is on it. */
for (const card of document.querySelectorAll<HTMLElement>("[data-look]")) {
  const button = document.createElement("button");
  button.className = card.dataset.look!;
  button.type = "button";
  button.innerHTML = `<svg class="icon" aria-hidden="true"><use href="/icons/ui-1.svg#eye"/></svg>`;
  button.append(t("Quick look", "झलक"));
  button.ariaLabel = `${t("Quick look", "झलक")}: ${card.querySelector("h2, h3")?.textContent}`;
  const load = () => import("./quick-look");
  button.addEventListener("pointerenter", load, { once: true });
  button.addEventListener("click", async () => (await load()).look(card));
  card.append(button);
}

/** Pages are the same for everyone, so the browser finds out who is looking. */
async function account(link: HTMLAnchorElement) {
  link.href = `/${lang}/account`;
  link.classList.add(link.dataset.account!);
  const word = document.createElement("span");
  word.textContent = t("My account", "मेरा खाता");
  link.replaceChildren(word);
  // The page of notices marks all of them read, so a number there would be out of date at once.
  const [me, notices] = await Promise.all([
    ask<Me>("/me"),
    location.pathname === `/${lang}/account` ? null : ask<{ unread: number }>("/me/notifications"),
  ]);
  const unread = notices?.unread ?? 0;
  if (unread > 0) {
    const [count, words] = [document.createElement("span"), document.createElement("span")];
    count.className = link.dataset.count!;
    count.ariaHidden = "true";
    count.textContent = unread > 99 ? "99+" : String(unread);
    words.className = link.dataset.hidden!;
    words.textContent = t(`, ${unread} unread ${unread === 1 ? "notice" : "notices"}`, `, ${unread} बिना पढ़ी सूचनाएँ`);
    link.append(count, words);
  }
  if (!me) return;
  if ("Notification" in window) void import("@/lib/push").then(({ keepPush }) => keepPush(me.id));
  const mark = document.querySelector("[data-restriction]");
  if (me.status === "restricted" && mark) {
    const { RestrictionMark } = await import("@/components/restriction-mark");
    await show(mark, ({ createElement }) => createElement(RestrictionMark, { lang, restriction: me.restriction }));
  }
}
if (signedIn) {
  const link = document.querySelector<HTMLAnchorElement>("a[data-account]");
  if (link) void account(link);
  // Calls ring on whatever page is open.
  void import("@/components/ringer").then(({ Ringer }) =>
    show(atEnd(), ({ createElement }) => createElement(Ringer, { lang })),
  );
}

// An installed site keeps its worker. Nobody is asked on arrival, only after a useful act, once in a while.
if (matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone) {
  navigator.serviceWorker?.register("/sw.js").catch(() => {});
}
let offered: Event | null = null;
addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  offered = event;
});
addEventListener(USEFUL_ACT, async () => {
  let last: number;
  try {
    last = Number(localStorage.getItem(INSTALL_LATER));
  } catch {
    return;
  }
  if (Date.now() - last < 60 * 86_400_000 || document.querySelector("[data-install]")) return;
  const holder = atEnd();
  holder.dataset.install = "";
  const { InstallHint } = await import("@/components/install-hint");
  await show(holder, ({ createElement }) =>
    createElement(InstallHint, { lang, offered: offered as never, close: () => holder.remove() }),
  );
});
