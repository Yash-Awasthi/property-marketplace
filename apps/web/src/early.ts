/**
 * Written into the page itself: alone in its script tag it is small enough, and it must run before any file loads.
 * On a slow phone people type and tap before the parts of a page run. React then puts back the empty
 * field it knows, and a tap is lost. So what happens to such a part is kept and done again once it runs.
 */
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const GIVE_UP_MS = 30_000;
const waiting = new Map<Element, () => void>();

/** What a part was given from outside lies in a slot. It is plain HTML, which works by itself. */
const isEarly = (element: Element) => {
  const holder = element.closest<HTMLElement>("astro-island, astro-slot");
  return holder?.localName === "astro-island" && holder.dataset.runs === undefined;
};

function keep(element: Element, again: () => void) {
  if (!waiting.size) requestAnimationFrame(look);
  // Typing goes on, so the last words of a field count, but in the place of the first.
  waiting.set(element, again);
}

const until = performance.now() + GIVE_UP_MS;
function look() {
  for (const [element, again] of waiting) {
    // In order: a button must not be pressed before its field is filled.
    if (isEarly(element)) break;
    waiting.delete(element);
    if (element.isConnected) again();
  }
  if (waiting.size && performance.now() < until) requestAnimationFrame(look);
}

function write(field: Field, value: string) {
  // React compares with the last value it saw, and this way of writing passes it by.
  const { set } = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!;
  field.value = "";
  set!.call(field, value);
  field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

addEventListener(
  "input",
  ({ target }) => {
    if (!(target instanceof Element) || !isEarly(target)) return;
    if (target instanceof HTMLInputElement && /^(checkbox|radio)$/.test(target.type)) {
      const { checked } = target;
      keep(target, () => target.checked !== checked && target.click());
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
    event.preventDefault();
    keep(button, () => button.click());
  },
  true,
);
