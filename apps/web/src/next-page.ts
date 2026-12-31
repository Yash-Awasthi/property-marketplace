/** Gets the next page before it is asked for. On a phone that saves data nothing is fetched before a touch. */
import { isThrifty, line } from "@/lib/thrifty";
import "./meanwhile";

const SAME_FOR_ALL =
  /^\/(en|hi)(\/(property|locality|in|projects|places|guides|legal|search|seller|business)(\/.*)?)?$/;
/** In view for this long, a link is being looked at. */
const LOOKED_AT_MS = 400;

const most = isThrifty() ? 0 : line()?.effectiveType === "3g" ? 2 : 4;

const sent = new Set<string>([location.href.split("#")[0]!]);
const get = (link: HTMLAnchorElement | null | undefined) => {
  if (!link || link.origin !== location.origin || link.target || link.hasAttribute("download")) return;
  const url = link.href.split("#")[0]!;
  if (sent.has(url) || !SAME_FOR_ALL.test(link.pathname)) return;
  sent.add(url);
  navigator.serviceWorker?.controller?.postMessage({ early: [url] });
};

/** The first properties somebody rests on. A search costs the server more, so it waits for a touch. */
function watch() {
  let left = most;
  const timers = new Map<Element, ReturnType<typeof setTimeout>>();
  const seen = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        clearTimeout(timers.get(target));
        if (!isIntersecting) continue;
        timers.set(
          target,
          setTimeout(() => {
            if (left-- <= 0) return seen.disconnect();
            seen.unobserve(target);
            get(target.querySelector("a"));
          }, LOOKED_AT_MS),
        );
      }
    },
    { threshold: 0.6 },
  );
  for (const card of document.querySelectorAll("[data-card]")) seen.observe(card);
}

/** The map further down and what it starts with. It is large, so only somebody who scrolls gets it before it is near. */
async function getLater() {
  const files = document.querySelector<HTMLMetaElement>('meta[name="later"]')?.content.split(" ").values() ?? [];
  const some = async () => {
    // All take from the same row, so that three are on the way at a time.
    for (const file of files) await fetch(`/_astro/${file}`, { priority: "low" }).then((reply) => reply.arrayBuffer());
  };
  await Promise.all([some(), some(), some()]);
}

/** `first` is the sign that brought this file. */
export function start(first: Event) {
  const touched = ({ target }: Event) => target instanceof Element && get(target.closest("a"));
  for (const sign of ["pointerdown", "focusin"]) addEventListener(sign, touched, { passive: true });
  if (first.type === "pointerdown") touched(first);
  let resting: ReturnType<typeof setTimeout> | undefined;
  addEventListener("pointerover", (event) => {
    clearTimeout(resting);
    if (event.pointerType === "mouse") resting = setTimeout(() => touched(event), 65);
  });
  if (!most) return;
  watch();
  const later = () => getLater().catch(() => {});
  if (first.type === "scroll") void later();
  else addEventListener("scroll", later, { once: true, passive: true });
}
