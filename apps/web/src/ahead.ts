/**
 * Starts the service worker (public/sw.js), which shows pages again for three minutes, and hands it the styles of this
 * one. What helps with the next page (src/next-page.ts) comes at the first sign that somebody goes on.
 */
const SIGNS = ["pointerdown", "pointermove", "keydown", "scroll"];

function begin(event: Event) {
  for (const sign of SIGNS) removeEventListener(sign, begin);
  void import("./next-page").then(({ start }) => start(event));
}

async function start() {
  await navigator.serviceWorker.register("/sw.js");
  const { active } = await navigator.serviceWorker.ready;
  const styles = [...document.querySelectorAll<HTMLStyleElement>("style[data-file]")];
  if (styles.length) active?.postMessage({ styles: styles.map((style) => [style.dataset.file, style.textContent]) });
}

for (const sign of SIGNS) addEventListener(sign, begin, { passive: true });
if (import.meta.env.PROD && navigator.serviceWorker) start().catch(() => {});
