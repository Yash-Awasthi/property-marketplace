import { boxOf, inner } from "@/lib/scale";
import { make } from "./layer";

/** The words of a title, in our own look and sooner than the browser shows them. */
let tip: HTMLElement | undefined;
let timer: ReturnType<typeof setTimeout>;

const hide = () => {
  clearTimeout(timer);
  tip?.remove();
  tip = undefined;
};
export function tipFor(over: Element) {
  const target = over.closest<HTMLElement>("[title], [data-tip]");
  if (!target) return hide();
  if (target.title) {
    target.dataset.tip = target.title;
    // Where it was the only name of a button it stays that.
    if (!target.textContent!.trim() && !target.ariaLabel) target.ariaLabel = target.title;
    target.removeAttribute("title");
  }
  hide();
  if (!target.dataset.tip) return;
  timer = setTimeout(() => {
    stand(target, target.dataset.tip!).ariaHidden = "true";
  }, 350);
}
/** Words that come by themselves, are read out and go again. */
export function showTip(target: Element, words: string, stays: number) {
  hide();
  stand(target, words).role = "status";
  timer = setTimeout(hide, stays);
}
function stand(target: Element, words: string) {
  tip = make("p", { class: "own-tip", popover: "manual" }, words);
  (target.closest("dialog[open]") ?? document.body).append(tip);
  tip.showPopover();
  const box = boxOf(target);
  const middle = box.left + box.width / 2 - tip.offsetWidth / 2;
  tip.style.left = `${Math.max(8, Math.min(middle, inner().width - tip.offsetWidth - 8))}px`;
  tip.style.top = `${box.top > tip.offsetHeight + 16 ? box.top - tip.offsetHeight - 8 : box.bottom + 8}px`;
  return tip;
}
document.addEventListener("pointerdown", hide, true);
document.addEventListener("scroll", hide, { capture: true, passive: true });
document.addEventListener("keydown", hide);
