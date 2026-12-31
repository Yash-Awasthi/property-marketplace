import { boxOf, fit, inner, scale } from "@/lib/scale";

/** A list or a calendar over the page. On a small screen it comes up from the lower edge as a sheet. */
export interface Layer {
  panel: HTMLElement;
  close: (back?: boolean) => void;
}

export const lang = () => (document.documentElement.lang === "hi" ? "hi" : "en");
export const say = (en: string, hi: string) => (lang() === "hi" ? hi : en);

export function icon(name: string, size = 20) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  svg.style.cssText = `width:${size}px;height:${size}px`;
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `/icons/ui-1.svg#${name}`);
  svg.append(use);
  return svg;
}

export function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  set: Record<string, string> = {},
  ...inside: (Node | string)[]
) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(set)) element.setAttribute(name, value);
  element.append(...inside);
  return element;
}

/** The words of a field, for the head of the sheet and for screen readers. */
export function nameOf(field: HTMLElement): string {
  const label = (field as HTMLInputElement).labels?.[0];
  if (!label) return field.getAttribute("aria-label") ?? "";
  const copy = label.cloneNode(true) as HTMLElement;
  for (const inner of copy.querySelectorAll("select, input, output, svg, [aria-hidden], [class*=help]")) inner.remove();
  return copy.textContent!.replace(/\s+/g, " ").trim();
}

/** Sets a value as a person would, so that React and the scripts of the page hear of it. */
export function put(field: HTMLInputElement | HTMLSelectElement, value: string) {
  const kind = field instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(kind.prototype, "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}

const SMALL = "(max-width: 640px)";
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The least height in which a list can be read and scrolled. */
const LEAST = 160;
/** A field can be drawn as a larger box than its own, with its name inside. */
const boxAround = (field: HTMLElement) => boxOf(field.closest("[data-cell]") ?? field);
const roomBelow = (field: HTMLElement) => inner().height - boxAround(field).bottom - 16;

/**
 * Always below the field, never over what stands above it. What does not fit scrolls. A field with `data-columns`
 * first puts its list in two columns. Returns how high it would be with room enough.
 */
export function stand(panel: HTMLElement, field: HTMLElement, least: number, most = 440): number {
  const box = boxAround(field);
  const screen = inner();
  const below = roomBelow(field);
  const list = panel.querySelector<HTMLElement>("[role=listbox]");
  // Measured at its full height the list would lose its place.
  const read = list?.scrollTop ?? 0;
  const set = (wanted: number) => {
    const width = Math.min(Math.max(box.width, wanted), screen.width - 16);
    panel.style.width = `${width}px`;
    panel.style.left = `${Math.max(8, Math.min(box.left, screen.width - width - 8))}px`;
  };
  panel.style.maxHeight = "";
  if (list) delete list.dataset.rows;
  set(least);
  if (list && field.dataset.columns !== undefined && panel.scrollHeight > below) {
    const rows = Math.ceil(list.children.length / 2);
    list.dataset.rows = String(rows);
    list.style.setProperty("--rows", String(rows));
    set(430);
  }
  const wanted = Math.min(panel.scrollHeight, most);
  const height = Math.max(LEAST, Math.min(below, most));
  panel.style.maxHeight = `${height}px`;
  if (list) {
    list.toggleAttribute("data-scrolls", list.scrollHeight > list.clientHeight + 1);
    list.scrollTop = read;
  }
  // Where the page cannot make room, the lower edge of the screen holds the list.
  panel.style.top = `${Math.min(box.bottom + 6, screen.height - Math.min(wanted, height) - 8)}px`;
  return wanted;
}

/** Moves the page a little when hardly anything of a list, or not the whole of a calendar, fits below the field. */
export function makeRoom(field: HTMLElement, height: number, whole = false) {
  const missing = (whole ? height : Math.min(height, LEAST)) - roomBelow(field);
  if (missing <= 0) return;
  let from: HTMLElement | null = field.parentElement;
  while (from && !(from.scrollHeight > from.clientHeight && /auto|scroll/.test(getComputedStyle(from).overflowY)))
    from = from.parentElement;
  // A field near the top of a low screen stays in sight.
  const by = Math.min(whole ? missing : missing + 80, Math.max(0, boxAround(field).top - 90));
  (from ?? document.scrollingElement!).scrollBy({ top: by * scale(), behavior: calm() ? "instant" : "smooth" });
}

let open: { field: HTMLElement; layer: Layer } | undefined;
export const openFor = (field: HTMLElement) => open?.field === field;

export function openLayer(field: HTMLElement, kind: string, least: number, closed?: () => void): Layer {
  open?.layer.close(false);
  const panel = make("div", { class: `own-panel ${kind}` });
  const host = make("div", { class: "own", popover: "manual" }, panel);
  const sheet = matchMedia(fit(SMALL)).matches;
  if (sheet) {
    host.dataset.sheet = "";
    const shut = make(
      "button",
      { type: "button", class: "own-shut", "aria-label": say("Close", "बंद करें") },
      icon("x", 20),
    );
    shut.addEventListener("click", () => close());
    panel.append(make("div", { class: "own-head" }, make("strong", {}, nameOf(field)), shut));
  }
  // What stands behind a dialog cannot be pressed, so the layer goes into it.
  (field.closest("dialog[open]") ?? document.body).append(host);
  // The page must not take a press in here for one beside its own menus.
  for (const name of ["pointerdown", "mousedown", "touchend", "click"])
    host.addEventListener(name, (event) => event.stopPropagation());
  host.addEventListener("click", (event) => event.target === host && close());
  host.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key !== "Escape" && event.key !== "Tab") return;
    if (event.key === "Tab" && panel.contains(document.activeElement) && kind !== "own-list") return;
    if (event.key === "Escape") event.preventDefault();
    close();
  });
  host.showPopover();
  const most = kind === "own-calendar" ? 560 : 440;
  const place = (event?: Event) => {
    if (!field.isConnected) return close(false);
    // The list itself moves nothing.
    if (event?.target instanceof Node && panel.contains(event.target)) return;
    if (!sheet) stand(panel, field, least, most);
  };
  addEventListener("scroll", place, { capture: true, passive: true });
  addEventListener("resize", place);
  field.dataset.open = "";
  const from = sheet ? "translateY(100%)" : "translateY(-6px) scale(0.985)";
  requestAnimationFrame(() => {
    if (sheet || open?.layer !== layer) return;
    makeRoom(field, stand(panel, field, least, most), kind === "own-calendar");
  });
  panel.animate(calm() ? [{ opacity: 0 }, {}] : [{ opacity: sheet ? 1 : 0, transform: from }, {}], {
    duration: sheet ? 260 : 150,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
  });
  function close(back = true) {
    if (open?.layer !== layer) return;
    open = undefined;
    removeEventListener("scroll", place, { capture: true });
    removeEventListener("resize", place);
    delete field.dataset.open;
    closed?.();
    if (back) field.focus({ preventScroll: true });
    host.inert = true;
    host.ariaHidden = "true";
    const going = panel.animate(calm() ? [{}, { opacity: 0 }] : [{}, { opacity: sheet ? 1 : 0, transform: from }], {
      duration: sheet ? 180 : 90,
      easing: "ease-in",
      fill: "forwards",
    });
    host.dataset.going = "";
    void going.finished.finally(() => host.remove());
  }
  const layer: Layer = { panel, close };
  open = { field, layer };
  return layer;
}
