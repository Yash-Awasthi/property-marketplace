/** What every page does in the browser, without React: the header, faults, calls and the hint to install. */

import { reportFault } from "@/lib/page-fault";
import { pick } from "@/lib/pick";
import { boxOf, inner, scale } from "@/lib/scale";
import { looksSignedIn } from "@/lib/signed-in";
import type { Language } from "@/lib/site";
import type { Me } from "@/lib/types";
import { INSTALL_LATER, USEFUL_ACT } from "@/lib/useful";
import "./own/controls";
import "./zoom";

// A phone has a bar of its own and does not load ours. The same words are in controls.css.
if (matchMedia("(hover: hover) and (pointer: fine) and (forced-colors: none)").matches) void import("./page-bar");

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

/** The header follows the scrolling: a little way up shows a little of it, and the way down takes it along again. */
const page = document.documentElement;
const place = document.querySelector<HTMLElement>("[data-header]");
const header = place?.querySelector("header");
if (place && header) {
  // One notch of a mouse wheel is a long way. A finger moves the header exactly as far as the page.
  const share = matchMedia("(pointer: coarse)").matches ? 1 : 0.5;
  const photo = place.matches("[data-over-photo], [data-over-photo] *");
  /** On the last stretch to the top the glass dissolves. The words take the colour for the photo within a few pixels at the half, as nobody can read them in between.
   * All of it hangs on the place of the page alone, never on time, so that it keeps up with any speed. */
  let stretch = 120;
  const dissolve = (now: number) => {
    const part = Math.min(1, now / stretch);
    const glass = part * part * (3 - 2 * part);
    header.style.setProperty("--glass-in", glass.toFixed(3));
    header.style.setProperty("--dark", (photo ? Math.min(1, Math.max(0, (glass - 0.47) / 0.06)) : 1).toFixed(3));
    page.toggleAttribute("data-clear", photo && glass < 0.5);
  };
  let last = scrollY / scale();
  let shown = 0;
  let ending: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    clearTimeout(ending);
    ending = undefined;
    shown = 0;
    delete page.dataset.top;
    page.removeAttribute("data-clear");
    place.style.height = "";
    header.style.transform = "";
    page.style.setProperty("--under", "0px");
  };
  const follow = () => {
    const now = Math.min(Math.max(0, scrollY / scale()), page.scrollHeight - inner().height);
    const moved = last - now;
    last = now;
    if (now <= 0) {
      if (page.dataset.top) settle();
      return;
    }
    if (!page.dataset.top) {
      if (moved <= 0 || now <= place.offsetHeight) return;
      // Its place stays as high as it was, so that the page does not jump.
      place.style.height = `${place.offsetHeight}px`;
      // The heading on the photo must not pass below the words without glass between them.
      const heading = photo && document.querySelector("h1");
      if (heading) {
        const free = boxOf(heading).top + now - place.offsetHeight;
        stretch = Math.min(280, Math.max(48, free));
      }
      dissolve(now);
      page.dataset.top = "ready";
      header.style.transform = `translateY(${-header.offsetHeight}px)`;
      header.getBoundingClientRect();
      page.dataset.top = "back";
    }
    const whole = header.offsetHeight;
    const used = header.matches(":has(details[open], :focus-visible)");
    // Near the top of the page it is all there, ready to lie in its own place again.
    shown = used ? whole : Math.min(whole, Math.max(0, shown + moved * share, whole - now));
    const lower = Math.max(0, (place.offsetHeight - whole) / 2 - now);
    header.style.transform = `translateY(${shown - whole + lower}px)`;
    dissolve(now);
    // The shadow reaches far below it, and would be seen before the header is.
    header.style.setProperty("--shade", String(shown / whole));
    const under = shown > 20 ? `${whole}px` : "0px";
    if (page.style.getPropertyValue("--under") !== under) page.style.setProperty("--under", under);
    if (shown > 0) {
      clearTimeout(ending);
      ending = undefined;
    } else ending ??= setTimeout(settle, 260);
  };
  addEventListener("scroll", follow, { passive: true });
  // Somebody who comes to it with the keyboard sees all of it.
  header.addEventListener("focusin", () => page.dataset.top && follow());
}

/** Open menus of the header close when the person goes on elsewhere or presses Escape. */
const menus = [...document.querySelectorAll<HTMLDetailsElement>("details[data-menu]")];
/**
 * With a mouse the groups open when it rests on them, and not when it only passes. Once one is open its neighbour takes its
 * place at once, so that never two are seen. A click keeps the menu, and the next one closes it.
 */
const groups = [...document.querySelectorAll<HTMLDetailsElement>("nav > details[data-key]")];
/** In pixels for each millisecond. Faster than this the mouse is on its way to somewhere else. */
const PASSING = 0.35;
let opening: ReturnType<typeof setTimeout> | undefined;
for (const menu of groups) {
  const bar = menu.parentElement!;
  let closing: ReturnType<typeof setTimeout>;
  let passing = false;
  let last = { x: 0, y: 0, at: 0 };
  const rest = () => {
    clearTimeout(opening);
    const another = groups.some((one) => one !== menu && one.open);
    opening = setTimeout(
      () => {
        opening = undefined;
        bar.toggleAttribute("data-quick", another && groups.some((one) => one.open));
        for (const one of groups) if (one !== menu) one.open = false;
        menu.open = true;
        passing = true;
      },
      another ? 50 : 100,
    );
  };
  menu.addEventListener("pointerenter", (event) => {
    if (event.pointerType !== "mouse") return;
    clearTimeout(closing);
    last = { x: event.clientX, y: event.clientY, at: event.timeStamp };
    if (!menu.open) rest();
  });
  menu.addEventListener("pointermove", (event) => {
    if (opening === undefined || event.pointerType !== "mouse") return;
    const speed = Math.hypot(event.clientX - last.x, event.clientY - last.y) / Math.max(1, event.timeStamp - last.at);
    last = { x: event.clientX, y: event.clientY, at: event.timeStamp };
    if (speed > PASSING) rest();
  });
  menu.addEventListener("pointerleave", (event) => {
    if (event.pointerType !== "mouse") return;
    clearTimeout(opening);
    opening = undefined;
    clearTimeout(closing);
    if (!menu.open || !passing) return;
    // Long enough for a slanted way down into the open menu.
    closing = setTimeout(() => {
      // Its neighbour may have taken its place.
      if (!menu.open) return;
      bar.removeAttribute("data-quick");
      menu.open = false;
    }, 160);
  });
  menu.addEventListener("toggle", () => {
    if (!menu.open) passing = false;
  });
  menu.querySelector("summary")?.addEventListener("click", (event) => {
    clearTimeout(opening);
    opening = undefined;
    if (passing && menu.open && event.detail) event.preventDefault();
    passing = false;
  });
}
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
function addLooks() {
  for (const card of document.querySelectorAll<HTMLElement>("[data-look]:not([data-with-look])")) {
    card.dataset.withLook = "";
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
}
addLooks();
// The large map turns the pages of its list without loading this one again.
document.addEventListener("new-cards", addLooks);

document.addEventListener("click", async (event) => {
  const button = (event.target as Element).closest?.<HTMLButtonElement>("[data-sign-out]");
  if (!button) return;
  button.disabled = true;
  try {
    const { signOut } = await import("@/lib/push");
    await signOut();
    location.assign(`/${lang}`);
  } catch {
    button.disabled = false;
    button.lastChild!.textContent = t("Not signed out. Try again.", "साइन आउट नहीं हुआ। फिर कोशिश करें।");
  }
});

if (document.querySelector("[data-show]")) void import("./adverts");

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
