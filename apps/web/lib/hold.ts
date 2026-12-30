import { pick } from "./pick";

/**
 * A button with `data-hold` acts only after it was held for a moment, so that one stray tap ends or removes nothing.
 * It fills while it is held. A click that comes without a finger, a mouse or a key, as from a screen reader, counts at once.
 */
const HOLD = 600;
let held: { button: HTMLButtonElement; timer: ReturnType<typeof setTimeout>; done: boolean } | undefined;
let through: HTMLButtonElement | undefined;

const holdable = (target: EventTarget | null) => {
  const button = target instanceof Element ? target.closest<HTMLButtonElement>("button[data-hold]") : null;
  return button?.disabled || button?.dataset.work ? null : button;
};

function begin(button: HTMLButtonElement) {
  stop();
  button.dataset.hold = "on";
  const timer = setTimeout(() => {
    if (held) held.done = true;
    button.dataset.hold = "";
    button.dataset.held = "";
    through = button;
    button.click();
    through = undefined;
    // Without work to show, the filled button is empty again.
    setTimeout(() => button.dataset.work || delete button.dataset.held, 300);
  }, HOLD);
  held = { button, timer, done: false };
}

function stop() {
  if (!held) return;
  clearTimeout(held.timer);
  held.button.dataset.hold = "";
}

function hint(button: HTMLButtonElement) {
  const lang = document.documentElement.lang === "hi" ? "hi" : "en";
  void import("~/own/tip").then(({ showTip }) =>
    showTip(button, pick(lang)("Keep it pressed to confirm", "पुष्टि के लिए दबाए रखें"), 2200),
  );
}

if (typeof document !== "undefined") {
  document.addEventListener(
    "pointerdown",
    (event) => {
      held = undefined;
      const button = event.button === 0 ? holdable(event.target) : null;
      if (button) begin(button);
    },
    true,
  );
  document.addEventListener("pointermove", ({ clientX, clientY }) => {
    if (!held || held.done) return;
    const box = held.button.getBoundingClientRect();
    if (clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom) stop();
  });
  for (const name of ["pointerup", "pointercancel"]) document.addEventListener(name, stop, true);
  addEventListener("blur", stop);
  document.addEventListener(
    "click",
    (event) => {
      const target =
        event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-hold]") : null;
      if (!target || target === through || event.detail === 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!held?.done && !target.dataset.work) hint(target);
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (event) => {
      const button = event.key === "Enter" || event.key === " " ? holdable(event.target) : null;
      if (!button) return;
      event.preventDefault();
      if (!event.repeat) begin(button);
    },
    true,
  );
  document.addEventListener(
    "keyup",
    (event) => {
      const button = event.key === "Enter" || event.key === " " ? holdable(event.target) : null;
      if (!button || held?.button !== button) return;
      event.preventDefault();
      if (!held.done) hint(button);
      stop();
    },
    true,
  );
  // A long press on a phone opens a menu or marks the words.
  document.addEventListener("contextmenu", (event) => holdable(event.target) && event.preventDefault());
}
