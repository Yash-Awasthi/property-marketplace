/**
 * The page is shown between half and twice its size. The browser may zoom further, by keys, wheel or menu, and then the
 * page scales itself back by the same part. So it looks and is laid out as at the limit.
 */
import { backTo, MOST, scale, zoomOf } from "@/lib/scale";

/** Safari zooms without a change of the density. A finger on a phone is held by the limits in the head of the page. */
const safari = "GestureEvent" in window;
const mouse = matchMedia("(hover: hover) and (pointer: fine)");
const zoom = () =>
  mouse.matches ? zoomOf(devicePixelRatio, outerWidth / innerWidth, outerHeight / innerHeight, !safari) : 1;

/** A window is not measured exactly, and a hair more or less must not load or move anything. */
const follow = () => {
  const next = backTo(zoom());
  if (Math.abs(next / scale() - 1) > 0.005) void import("./zoom-back").then(({ scaleTo }) => scaleTo(backTo(zoom())));
};
follow();
addEventListener("resize", follow);

// Two fingers enlarge the picture of the page and not the page. That can only be stopped, not scaled back.
const pinch = () => visualViewport?.scale ?? 1;
const large = () => Math.min(MOST, zoom()) * pinch() >= MOST;
const turn = (event: WheelEvent) => {
  if (event.ctrlKey && event.deltaY < 0 && large()) event.preventDefault();
};
/** It is there only during a pinch, because it makes the browser wait before every scroll. */
visualViewport?.addEventListener("resize", () => {
  if (pinch() > 1) addEventListener("wheel", turn, { passive: false });
  else removeEventListener("wheel", turn);
});
document.addEventListener("gesturechange", (event) => {
  if ((event as Event & { scale: number }).scale > 1 && large()) event.preventDefault();
});
