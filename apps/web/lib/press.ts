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
const SEEN = 300;
/** What was taken away is said a little longer, as its button goes too. */
const SEEN_GONE = 650;
const STAYS = 1000;

/** Ends when the button has said how its work went. */
let showing: Promise<void> | undefined;
/** New data waits for this, as it often takes the button away. Never for long, in case the work goes on. */
export const signSeen = () => (showing ? Promise.race([showing, later(1500)]) : undefined);

export function showWork(button = pressed()): ((ending: Ending) => Promise<void>) | undefined {
  // Only what looks like a button has room for it.
  if (!button?.matches('[class*="button"]')) return undefined;
  const takesAway = button.matches('[class*="danger"]');
  const round = String(Math.random());
  button.dataset.round = round;
  button.dataset.work = "busy";
  button.ariaBusy = "true";
  let over = () => {};
  const mine = new Promise<void>((done) => {
    over = done;
  });
  showing = mine;
  const end = async (ending: Ending) => {
    if (button.dataset.round !== round) return;
    button.ariaBusy = null;
    if (ending === "none") {
      delete button.dataset.work;
      delete button.dataset.held;
      return;
    }
    button.dataset.work = ending === "done" && takesAway ? "gone" : ending;
    setTimeout(() => {
      if (button.dataset.round !== round) return;
      delete button.dataset.work;
      delete button.dataset.held;
      delete button.dataset.round;
    }, STAYS);
    // What was sent often takes its button with it.
    if (ending === "done" && (takesAway || (button as HTMLButtonElement).type === "submit"))
      await later(takesAway ? SEEN_GONE : SEEN);
  };
  return (ending) =>
    end(ending).finally(() => {
      over();
      if (showing === mine) showing = undefined;
    });
}
