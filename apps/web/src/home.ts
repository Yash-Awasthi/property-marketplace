import { forgetRecent, recent } from "@/lib/recent";
import "./suggest";

document.querySelector("[data-close-advert]")?.addEventListener("click", (event) => {
  (event.currentTarget as Element).closest("aside")?.remove();
});

/** The window with adverts: when somebody arrives, comes here first in a tab or loads the page again, and never over a search that has begun. */
const popup = document.querySelector<HTMLDialogElement>("[data-popup]");
const [visit] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
const SEEN = "advert-window";
const shown = () => {
  try {
    return Boolean(sessionStorage.getItem(SEEN));
  } catch {
    return false;
  }
};
const fresh =
  visit?.type === "reload" ||
  (visit?.type === "navigate" && (!document.referrer.startsWith(location.origin) || !shown()));
if (popup && fresh) {
  const open = () => {
    if (document.activeElement !== document.body || document.querySelector("dialog[open]")) return;
    popup.showModal();
    try {
      sessionStorage.setItem(SEEN, "1");
    } catch {
      // Without it the window opens again, which is no harm.
    }
    popup.focus();
  };
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const first = popup.querySelector<HTMLElement>("[data-slide]:not([hidden])");
  /** The page itself comes first on the line, then the picture. */
  const pictured = async () => {
    if (!first?.querySelector("img, video")) return;
    if (document.readyState !== "complete") {
      await new Promise((done) => addEventListener("load", done, { once: true }));
    }
    const { prepare } = await import("./adverts");
    await prepare(first)?.decode();
  };
  // Without its picture it opens too, only later.
  const there = Promise.race([pictured().catch(() => {}), wait(8000)]);
  void Promise.all([wait(1200), there]).then(open);
  popup.addEventListener("click", (event) => {
    if (event.target === popup) popup.close();
  });
}

/** The land and the sums stand further down, and load when they come near. */
const parts = new Map<Element, () => Promise<unknown>>();
const near = new IntersectionObserver(
  (entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      near.unobserve(target);
      void parts.get(target)!();
    }
  },
  { rootMargin: "300px" },
);
for (const [name, load] of [
  ["[data-land]", () => import("./land-map")],
  ["[data-budget]", () => import("./budget")],
] as const) {
  const part = document.querySelector(name);
  if (!part) continue;
  parts.set(part, load);
  near.observe(part);
}

const box = document.querySelector<HTMLElement>("[data-recent]");
const seen = recent();
if (box && seen.length) {
  box.querySelector("ul")!.append(
    ...seen.map(({ path, name }) => {
      const [line, link] = [document.createElement("li"), document.createElement("a")];
      link.href = `/${document.documentElement.lang}${path}`;
      link.textContent = name;
      line.append(link);
      return line;
    }),
  );
  box.querySelector("button")!.addEventListener("click", () => {
    forgetRecent();
    box.remove();
  });
  box.hidden = false;
}
