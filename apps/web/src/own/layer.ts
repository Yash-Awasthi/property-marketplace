import { boxOf, fit, inner } from "@/lib/scale";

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

/** Below the field, or above it where more room is. */
export function stand(panel: HTMLElement, field: HTMLElement, least: number, most = 440) {
  const box = boxOf(field);
  const screen = inner();
  const width = Math.min(Math.max(box.width, least), screen.width - 16);
  // The words above the field stay readable, or go out of sight as a whole.
  const words = (field as HTMLInputElement).labels?.[0];
  const label = words && boxOf(words);
  const top = label && box.top - label.top < 40 ? Math.min(box.top, label.top) : box.top;
  const [below, above] = [screen.height - box.bottom - 16, top - 16];
  panel.style.width = `${width}px`;
  panel.style.maxHeight = "";
  const up = below < Math.min(panel.scrollHeight, most > 440 ? 470 : 340) && above > below;
  panel.style.maxHeight = `${Math.max(140, Math.min(up ? above : below, most))}px`;
  panel.style.left = `${Math.max(8, Math.min(box.left, screen.width - width - 8))}px`;
  panel.style.top = up ? "auto" : `${box.bottom + 6}px`;
  panel.style.bottom = up ? `${screen.height - top + 6}px` : "auto";
  panel.dataset.up = up ? "" : "no";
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
  const place = () => {
    if (!field.isConnected) return close(false);
    if (!sheet) stand(panel, field, least, kind === "own-calendar" ? 560 : 440);
  };
  addEventListener("scroll", place, { capture: true, passive: true });
  addEventListener("resize", place);
  field.dataset.open = "";
  const from = sheet ? "translateY(100%)" : "translateY(-6px) scale(0.985)";
  requestAnimationFrame(place);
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
