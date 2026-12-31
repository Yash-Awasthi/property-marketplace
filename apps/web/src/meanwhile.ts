/**
 * Shows the shape of the next page while it is on its way, with what the pressed card already tells of it. A page that
 * is there at once is never covered.
 */
import { pick } from "@/lib/pick";

const AFTER_MS = 140;
/** The browser does not say when somebody stops a page that is loading. */
const AT_MOST_MS = 12_000;
const t = pick(document.documentElement.lang === "hi" ? "hi" : "en");

let shown: HTMLElement | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
function clear() {
  clearTimeout(timer);
  shown?.remove();
  shown = undefined;
}

const bone = (kind: string, text?: string | null) => {
  const part = document.createElement("span");
  part.dataset.bone = kind;
  if (text) part.textContent = text;
  return part;
};

function draw(path: string, card: Element | null | undefined) {
  clear();
  const box = document.createElement("div");
  box.dataset.meanwhile = "";
  const said = document.createElement("p");
  said.role = "status";
  said.ariaLabel = t("Loading", "लोड हो रहा है");
  const inner = document.createElement("div");
  if (/^\/(en|hi)\/property\//.test(path)) {
    const photo = bone("photo");
    const holder = card?.querySelector<HTMLElement>("[data-photo]");
    const image = holder?.querySelector("img");
    if (holder && image?.currentSrc) {
      photo.style.backgroundImage = `url("${image.currentSrc}")`;
      // It grows into the photo of the next page in place of the one on the card, which is covered now.
      holder.style.viewTransitionName = "";
      photo.style.viewTransitionName = "photo";
    }
    const words = [card?.querySelector("[data-price]")?.textContent, card?.querySelector("h2, h3")?.textContent];
    inner.append(photo, bone("title", words[0]), bone("line", words[1]), bone("line"), bone("row"));
  } else if (/^\/(en|hi)\/(search|in|projects|locality|compare)(\/|$)/.test(path)) {
    inner.append(bone("title"), bone("line"));
    for (let row = 0; row < 3; row++) inner.append(bone("card"));
  } else inner.append(bone("title"), bone("line"), bone("row"), bone("row"), bone("row"));
  box.append(said, inner);
  const header = document.querySelector("[data-header]")?.getBoundingClientRect();
  box.style.top = `${Math.max(0, header?.bottom ?? 0)}px`;
  document.body.append(box);
  shown = box;
  timer = setTimeout(clear, AT_MOST_MS);
}

function leave(address: string, card?: Element | null) {
  const { origin, pathname, search } = new URL(address, location.href);
  if (origin !== location.origin || !/^\/(en|hi)(\/|$)/.test(pathname)) return;
  if (pathname === location.pathname && search === location.search) return;
  clearTimeout(timer);
  timer = setTimeout(() => draw(pathname, card), AFTER_MS);
}

// On the window, after everybody else had the chance to take the press for themselves.
addEventListener("click", (event) => {
  const link = (event.target as Element).closest?.("a");
  if (!link || event.defaultPrevented || event.button || link.target || link.hasAttribute("download")) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  leave(link.href, link.closest("[data-card]"));
});
addEventListener("submit", (event) => {
  const form = event.target as HTMLFormElement;
  if (!event.defaultPrevented && form.method === "get" && !form.target) leave(form.action);
});
addEventListener("pagehide", () => clearTimeout(timer));
addEventListener("pageshow", ({ persisted }) => persisted && clear());
