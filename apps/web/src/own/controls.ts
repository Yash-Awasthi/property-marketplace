/**
 * Lists, calendars, suggestions and the words about a wrong field, in our own look on every page. The fields stay those of
 * the browser: without this file each still works, and what is chosen goes the usual way to the form.
 */
import { showWork } from "@/lib/press";

type Opened = HTMLSelectElement | HTMLInputElement;

const opened = (target: EventTarget | null): Opened | null => {
  const field = target instanceof Element ? target.closest("select, input") : null;
  if (field instanceof HTMLSelectElement) return field.disabled || field.multiple || field.size > 1 ? null : field;
  if (!(field instanceof HTMLInputElement) || !/^date(time-local)?$/.test(field.type)) return null;
  return field.disabled || field.readOnly ? null : field;
};

async function show(field: Opened) {
  if (field.dataset.open !== undefined) return;
  if (field instanceof HTMLSelectElement) (await import("./list")).openList(field);
  else (await import("./calendar")).openCalendar(field);
}

/** Where the last press began: a press on the label only moves the focus. */
let began: { target: EventTarget | null; at: number } = { target: null, at: 0 };
let moved = false;

document.addEventListener(
  "mousedown",
  (event) => {
    began = { target: event.target, at: event.timeStamp };
    const field = event.button === 0 ? opened(event.target) : null;
    if (!field) return;
    // The browser would open its own list now.
    event.preventDefault();
    field.focus({ preventScroll: true });
  },
  true,
);
document.addEventListener(
  "click",
  (event) => {
    const field = opened(event.target);
    if (!field) return;
    event.preventDefault();
    if (event.timeStamp - began.at < 800 && opened(began.target) !== field) return;
    void show(field);
  },
  true,
);
document.addEventListener("touchstart", () => (moved = false), { capture: true, passive: true });
document.addEventListener("touchmove", () => (moved = true), { capture: true, passive: true });
// Some phones open their own list from here, before there is a click.
document.addEventListener(
  "touchend",
  (event) => {
    const field = opened(event.target);
    if (!field || moved) return;
    event.preventDefault();
    void show(field);
  },
  { capture: true, passive: false },
);
document.addEventListener(
  "keydown",
  (event) => {
    const field = opened(event.target);
    if (!field || event.ctrlKey || event.metaKey) return;
    const list = field instanceof HTMLSelectElement;
    const opens = [" ", "F4", ...(list ? ["ArrowDown", "ArrowUp"] : [])];
    if (opens.includes(event.key) || (event.altKey && event.key === "ArrowDown")) {
      event.preventDefault();
      void show(field);
    } else if (!list && /^(\d|Arrow.*|Backspace)$/.test(event.key)) field.dataset.typing = "";
  },
  true,
);
document.addEventListener("focusout", ({ target }) => {
  if (target instanceof HTMLInputElement) delete target.dataset.typing;
});

// The list of the browser goes as soon as somebody comes to such a field.
document.addEventListener("focusin", ({ target }) => {
  if (!(target instanceof HTMLInputElement)) return;
  if (target.autocomplete === "one-time-code" && "OTPCredential" in window)
    void import("./text-code").then(({ waitForCode }) => waitForCode(target));
  if (!target.hasAttribute("list")) return;
  target.dataset.list = target.getAttribute("list")!;
  target.removeAttribute("list");
  // What is typed or pressed before that file is here counts too.
  let used = false;
  const use = () => {
    used = true;
  };
  for (const type of ["input", "click"]) target.addEventListener(type, use);
  void import("./list").then(({ suggestFor }) => {
    for (const type of ["input", "click"]) target.removeEventListener(type, use);
    suggestFor(target, used);
  });
});

let told = false;
document.addEventListener(
  "invalid",
  (event) => {
    event.preventDefault();
    // Every wrong field says so. The first one is enough at a time.
    if (told) return;
    told = true;
    setTimeout(() => {
      told = false;
    });
    void import("./fault").then(({ showFault }) => showFault(event.target as HTMLInputElement));
  },
  true,
);

// Both load only where there is something to explain or to play.
let tips: Promise<typeof import("./tip")> | undefined;
document.addEventListener("pointerover", ({ target, pointerType, timeStamp }) => {
  if (pointerType !== "mouse" || !(tips || (target as Element).closest("[title]"))) return;
  tips ??= import("./tip");
  // A press while it loads has already done what the words would explain.
  void tips.then(({ tipFor }) => began.at < timeStamp && tipFor(target as Element));
});
if (document.querySelector(".own-video")) void import("./video");

/** How far a slider is, for the coloured part of its line. */
const slide = (slider: HTMLInputElement) => {
  const [min, max] = [Number(slider.min || 0), Number(slider.max || 100)];
  slider.style.setProperty("--at", `${((Number(slider.value) - min) / (max - min)) * 100}%`);
};
for (const slider of document.querySelectorAll<HTMLInputElement>("input[type=range]")) slide(slider);
document.addEventListener("input", ({ target }) => {
  if (target instanceof HTMLInputElement && target.type === "range") slide(target);
});
document.addEventListener("focusin", ({ target }) => {
  if (target instanceof HTMLInputElement && target.type === "range") slide(target);
});
// A turn of the wheel over a number must scroll the page and not change the number.
document.addEventListener(
  "wheel",
  ({ target }) => {
    if (target instanceof HTMLInputElement && target.type === "number" && target === document.activeElement)
      target.blur();
  },
  { passive: true },
);

// A form that opens another page shows on its button that it is on the way.
addEventListener("submit", (event) => {
  const { submitter } = event as SubmitEvent;
  if (event.defaultPrevented || !(submitter instanceof HTMLButtonElement)) return;
  const end = showWork(submitter);
  addEventListener("pageshow", () => void end?.("none"), { once: true });
  setTimeout(() => void end?.("none"), 10_000);
});
