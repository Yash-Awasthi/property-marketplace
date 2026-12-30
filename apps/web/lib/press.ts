/**
 * What a button says about its own work: it fills while it is busy, then shows a green tick, a red cross for something
 * cancelled or removed, or shakes when it failed. The colours are in app/controls.css.
 */
export type Ending = "done" | "failed" | "none";

let last: { button: HTMLElement; at: number } | undefined;
const press = (button: Element | null | undefined) => {
  if (button instanceof HTMLElement) last = { button, at: performance.now() };
};
if (typeof document !== "undefined") {
  document.addEventListener("click", ({ target }) => press((target as Element).closest?.("button")), true);
  document.addEventListener("submit", (event) => press((event as SubmitEvent).submitter), true);
}

/** The button that was pressed a moment ago. */
export const pressed = () =>
  last && performance.now() - last.at < 1500 && last.button.isConnected ? last.button : undefined;
/** After a question on top of the page the work belongs to the button that asked. */
export const pressAgain = (button: HTMLElement | undefined) => press(button);

const later = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
/** Long enough to see the sign, short enough not to wait for it. */
const SEEN = 450;
const STAYS = 1300;

export function showWork(button = pressed()): ((ending: Ending) => Promise<void>) | undefined {
  // Only what looks like a button has room for it.
  if (!button?.matches('[class*="button"]')) return undefined;
  const takesAway = button.matches('[class*="danger"]');
  const round = String(Math.random());
  button.dataset.round = round;
  button.dataset.work = "busy";
  button.ariaBusy = "true";
  return async (ending) => {
    if (button.dataset.round !== round) return;
    button.ariaBusy = null;
    if (ending === "none") {
      delete button.dataset.work;
      return;
    }
    button.dataset.work = ending === "done" && takesAway ? "gone" : ending;
    setTimeout(() => {
      if (button.dataset.round !== round) return;
      delete button.dataset.work;
      delete button.dataset.round;
    }, STAYS);
    // What was sent often takes its button with it.
    if (ending === "done" && (takesAway || (button as HTMLButtonElement).type === "submit")) await later(SEEN);
  };
}
