/**
 * Written into the page itself: alone in its script tag it is small enough, and it must run before any file loads.
 * On a slow phone people type and tap before the parts of a page run. React then puts back the empty
 * field it knows, and a tap is lost. So what happens to such a part is kept and done again once it runs.
 */
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

// Styles hold back what can wait until the first view is complete.
const root = document.documentElement;
root.dataset.loading = "";
addEventListener("load", () => delete root.dataset.loading, { once: true });

const GIVE_UP_MS = 30_000;
const waiting = new Map<Element, { again: () => void; until: number }>();

/** What a part was given from outside lies in a slot. It is plain HTML, which works by itself. */
const isEarly = (element: Element) => {
  const holder = element.closest<HTMLElement>("astro-island, astro-slot");
  return holder?.localName === "astro-island" && holder.dataset.runs === undefined;
};

function keep(element: Element, again: () => void) {
  // Typing goes on, so the last words of a field count, but in the place of the first.
  waiting.set(element, { again, until: performance.now() + GIVE_UP_MS });
  // A click by a screen reader or by voice has no pointer before it, and wanted.ts would not see it.
  element.dispatchEvent(new Event("wanted", { bubbles: true }));
}

/** Said by start-part.ts in the moment a part runs, before anything else can happen to its empty fields. */
addEventListener("part-runs", () => {
  for (const [element, { again, until }] of waiting) {
    if (isEarly(element)) continue;
    waiting.delete(element);
    if (element.isConnected && performance.now() < until) again();
  }
});

function write(field: Field, value: string) {
  // React compares with the last value it saw, and this way of writing passes it by.
  const own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!;
  field.value = "";
  own.set!.call(field, value);
  field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

addEventListener(
  "input",
  ({ target }) => {
    if (!(target instanceof Element) || !isEarly(target)) return;
    if (target instanceof HTMLInputElement && /^(checkbox|radio)$/.test(target.type)) {
      const { checked } = target;
      // The box may still show the choice while React does not know it, so it is always pressed once more.
      keep(target, () => {
        target.checked = !checked;
        target.click();
      });
    } else if (/^(input|textarea|select)$/.test(target.localName) && (target as HTMLInputElement).type !== "file") {
      const { value } = target as Field;
      keep(target, () => write(target as Field, value));
    }
  },
  true,
);

addEventListener(
  "click",
  (event) => {
    const button = event.target instanceof Element && event.target.closest("button");
    if (!button || !isEarly(button)) return;
    // A part that is just starting must not see it too, or it is done twice.
    event.preventDefault();
    event.stopImmediatePropagation();
    keep(button, () => button.click());
  },
  true,
);

// start-part.ts waits for the release: a part that starts under a finger moves the page, and the press lands beside its target.
for (const type of ["pointerdown", "pointerup", "pointercancel"])
  addEventListener(type, () => root.toggleAttribute("data-pressed", type === "pointerdown"), true);

/** What a finger came down on. React finishes a part at once when it is pressed, so that part can still move away. */
let aim: { element: HTMLElement; x: number; y: number } | undefined;

addEventListener(
  "pointerdown",
  ({ target, clientX: x, clientY: y, button }) => {
    const element =
      button === 0 &&
      target instanceof Element &&
      target.closest<HTMLElement>("a, button, input, label, select, textarea");
    aim = element && isEarly(element) ? { element, x, y } : undefined;
  },
  true,
);
addEventListener(
  "pointerup",
  ({ clientX: x, clientY: y }) => {
    if (!aim || Math.hypot(x - aim.x, y - aim.y) > 10) return;
    const { element } = aim;
    if (element.contains(document.elementFromPoint(x, y))) return;
    element.focus({ preventScroll: true });
    element.click();
  },
  true,
);

/** The strip of photos a finger came down on before it could follow. */
let strip: { element: Element; x: number } | undefined;

addEventListener(
  "pointerdown",
  ({ target, clientX: x, pointerType }) => {
    const element = pointerType !== "mouse" && target instanceof Element && target.closest("[data-hero]");
    strip = element && isEarly(element) ? { element, x } : undefined;
  },
  true,
);
// The part can start while the finger is still moving, but it follows only a finger that it saw come down.
addEventListener(
  "pointerup",
  ({ clientX }) => {
    const by = strip ? clientX - strip.x : 0;
    if (!strip || Math.abs(by) < 40) return;
    const { element } = strip;
    const turn = () => element.parentElement!.querySelector<HTMLElement>(`[data-step="${by < 0 ? 1 : -1}"]`)?.click();
    if (isEarly(element)) keep(element, turn);
    else turn();
  },
  true,
);

// The Enter key sends a form without a tap, and the browser would load the page again.
addEventListener(
  "submit",
  (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !isEarly(form)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    keep(form, () => form.requestSubmit());
  },
  true,
);
