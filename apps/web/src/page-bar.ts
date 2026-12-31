/**
 * Our own bars, laid over what scrolls. The bar of a browser stands beside the page, cannot see what is under it, and
 * looks different in each browser. These only show and move the place: wheel, keys and touch scroll as always. The page
 * has one all the time, and a box inside it while the mouse or the focus is there. Only with a mouse, see controls.css,
 * which takes the bars of the browser away.
 */
import { boxOf } from "@/lib/scale";

/** Where along the grip it looks at what is under it. */
const PARTS = [0.04, 0.27, 0.5, 0.73, 0.96];

const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
const known = new Map<string, number | undefined>();
/** How light a colour is, from 0 to 1, or nothing for one that is seen through. */
function lightOf(colour: string): number | undefined {
  if (!paint || known.has(colour)) return known.get(colour);
  paint.clearRect(0, 0, 1, 1);
  paint.fillStyle = colour;
  paint.fillRect(0, 0, 1, 1);
  const [red, green, blue, solid] = paint.getImageData(0, 0, 1, 1).data as unknown as [number, number, number, number];
  const light = solid < 128 ? undefined : (0.299 * red + 0.587 * green + 0.114 * blue) / 255;
  known.set(colour, light);
  return light;
}

/** Whether a picture or something dark lies under this point of the window. */
function isDeep(x: number, y: number): boolean {
  for (const element of document.elementsFromPoint(x, y)) {
    if (element.closest(".page-bar")) continue;
    if (/^(img|video|canvas)$/i.test(element.tagName)) return true;
    const { backgroundColor, backgroundImage } = getComputedStyle(element);
    if (backgroundImage.includes("url(")) return true;
    const colours = backgroundImage.match(/(?:rgb|okl|lab|lch|color)[a-z]*\([^()]*\)/g) ?? [];
    for (const colour of [...colours, backgroundColor]) {
      const light = lightOf(colour);
      if (light !== undefined) return light < 0.5;
    }
  }
  return false;
}

/** Whether there is more of this box than it shows. */
const isLong = (box: Element) => box.scrollHeight > box.clientHeight + 1;

function barOf(target: HTMLElement, host: Element, inside: boolean) {
  const grip = document.createElement("i");
  const bar = document.createElement("div");
  bar.className = "page-bar";
  bar.ariaHidden = "true";
  bar.append(grip);

  let asked = 0;
  let looked = 0;
  let later: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    clearTimeout(later);
    looked = performance.now();
    const { top, height, left, width } = grip.getBoundingClientRect();
    // Half over a photo it is half glass, so it turns while it slides over the edge.
    const deep = PARTS.filter((part) => isDeep(left + width / 2, top + height * part)).length;
    bar.style.setProperty("--thumb-glass", String(deep / PARTS.length));
  };
  const draw = () => {
    asked = 0;
    const [whole, seen] = [target.scrollHeight, target.clientHeight];
    bar.hidden = !isLong(target);
    if (bar.hidden) return;
    if (inside) {
      // Clear of the edge and of round corners.
      const { right, top, height } = boxOf(target);
      bar.style.left = `${right - 20}px`;
      bar.style.top = `${top + 10}px`;
      bar.style.height = `${height - 20}px`;
    }
    const track = bar.clientHeight;
    const length = Math.min(track, Math.max(inside ? 32 : 56, (track * seen) / whole));
    grip.style.height = `${length}px`;
    grip.style.translate = `0 ${((track - length) * target.scrollTop) / (whole - seen)}px`;
    // To look under the bar costs more than to move it, so that is done less often, and once more at the end.
    if (performance.now() - looked > 60) look();
    else {
      clearTimeout(later);
      later = setTimeout(look, 70);
    }
  };
  const soon = () => {
    if (!asked) asked = requestAnimationFrame(draw);
  };

  bar.addEventListener("pointerdown", (event) => {
    if (event.button) return;
    const box = grip.getBoundingClientRect();
    if (event.target !== grip) {
      target.scrollBy({ top: Math.sign(event.clientY - box.top) * target.clientHeight * 0.9 });
      return;
    }
    const from = target.scrollTop;
    const room = bar.getBoundingClientRect().height - box.height;
    if (room <= 0) return;
    const move = ({ clientY }: PointerEvent) =>
      target.scrollTo({
        top: from + ((clientY - event.clientY) / room) * (target.scrollHeight - target.clientHeight),
        behavior: "instant",
      });
    const end = () => {
      grip.removeEventListener("pointermove", move);
      delete bar.dataset.held;
    };
    grip.setPointerCapture(event.pointerId);
    bar.dataset.held = "";
    grip.addEventListener("pointermove", move);
    grip.addEventListener("lostpointercapture", end, { once: true });
  });
  if (inside) {
    bar.dataset.inside = "";
    // Above everything, and not cut or moved by the box it lies in.
    bar.popover = "manual";
    // A press on it is not one beside the list that it belongs to, and leaves the focus where it is.
    for (const name of ["pointerdown", "mousedown", "click"])
      bar.addEventListener(name, (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
    bar.addEventListener(
      "wheel",
      (event) => {
        if (event.ctrlKey) return;
        event.preventDefault();
        target.scrollBy({ top: event.deltaY * (event.deltaMode ? 24 : 1), behavior: "instant" });
      },
      { passive: false },
    );
  } else bar.addEventListener("pointerdown", (event) => event.preventDefault());
  host.append(bar);
  if (inside) bar.showPopover();
  draw();
  const drop = () => {
    clearTimeout(later);
    bar.inert = true;
    void bar
      .animate({ opacity: 0 }, { duration: 200, easing: "ease-in", fill: "forwards" })
      .finished.finally(() => bar.remove());
  };
  return { target, bar, soon, drop };
}

const main = barOf(document.scrollingElement as HTMLElement, document.body, false);
addEventListener("scroll", main.soon, { passive: true });
addEventListener("resize", main.soon);
new ResizeObserver(main.soon).observe(document.body);

let inner: ReturnType<typeof barOf> | undefined;
let watch: ReturnType<typeof setInterval> | undefined;
function leave() {
  clearInterval(watch);
  inner?.drop();
  inner = undefined;
}
function enter(target: HTMLElement) {
  if (inner?.target === target) return inner.soon();
  if (inner && "held" in inner.bar.dataset) return;
  leave();
  // What stands behind a dialog cannot be pressed, and a list goes together with its bar.
  inner = barOf(target, target.closest("dialog[open], [popover]") ?? document.body, true);
  // A box can close, grow or move without a sign.
  watch = setInterval(() => (target.isConnected && target.checkVisibility() ? inner?.soon() : leave()), 200);
}
/** Firefox says of a text box that it does not scroll. */
const canScroll = (box: Element) =>
  box instanceof HTMLTextAreaElement || /auto|scroll/.test(getComputedStyle(box).overflowY);
/** The box around this that scrolls, if any but the page does. */
function boxAt(from: EventTarget | null): HTMLElement | undefined {
  for (let at = from instanceof Element ? from : null; at && at !== document.body; at = at.parentElement)
    if (at instanceof HTMLElement && isLong(at) && canScroll(at)) return at;
  return undefined;
}

document.addEventListener(
  "pointerover",
  ({ target }) => {
    if (inner && (inner.bar.contains(target as Node) || "held" in inner.bar.dataset)) return;
    const box = boxAt(target);
    if (box) enter(box);
    else if (!inner?.target.contains(document.activeElement) && inner?.target.role !== "listbox") leave();
  },
  { capture: true, passive: true },
);
document.addEventListener(
  "scroll",
  ({ target }) => {
    if (target instanceof HTMLElement && boxAt(target) === target) enter(target);
    else inner?.soon();
  },
  { capture: true, passive: true },
);
// A list opens, or takes its size, just after its field has the focus or a press.
for (const name of ["focusin", "input", "click"])
  document.addEventListener(
    name,
    () =>
      setTimeout(() => {
        const list = [...document.querySelectorAll<HTMLElement>("[role=listbox]")].find(
          (one) => one.checkVisibility() && boxAt(one) === one,
        );
        const box = list ?? boxAt(document.activeElement);
        if (box) enter(box);
      }, 80),
    { capture: true, passive: true },
  );
