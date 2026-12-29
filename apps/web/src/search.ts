import { followAddress } from "@/lib/follow-address";

const links = document.querySelectorAll<HTMLAnchorElement>("a[data-kept-link]");
function point() {
  const now = new URLSearchParams(location.search);
  for (const link of links) {
    const url = new URL(link.dataset.keptLink!, location.href);
    for (const key of ["view", "at"]) {
      const value = now.get(key);
      if (value && url.searchParams.get(key) !== value) url.searchParams.set(key, value);
    }
    link.href = url.pathname + url.search;
  }
}
point();
followAddress(point);

const toggle = document.querySelector<HTMLElement>("[data-filter-toggle]");
const box = toggle?.querySelector("input");
if (toggle && box) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = toggle.className;
  button.textContent = toggle.textContent;
  button.setAttribute("aria-controls", "search-filters");
  // As it is now: it may have been tapped before this ran.
  button.ariaExpanded = String(box.checked);
  button.addEventListener("click", () => {
    button.ariaExpanded = String(button.ariaExpanded !== "true");
  });
  const focused = document.activeElement === box;
  toggle.replaceWith(button);
  if (focused) button.focus();
}

/** An advert counts after half of it was in view for a second. */
const advert = document.querySelector<HTMLElement>("[data-advert]");
if (advert) {
  let timer: ReturnType<typeof setTimeout>;
  const watch = new IntersectionObserver(
    ([entry]) => {
      clearTimeout(timer);
      if (!entry?.isIntersecting) return;
      timer = setTimeout(async () => {
        if (document.visibilityState !== "visible") return;
        watch.disconnect();
        const { api } = await import("@/lib/api");
        const { advert: id, token } = advert.dataset;
        api(`/adverts/${id}/seen`, { method: "POST", body: { token } }).catch(() => {});
      }, 1000);
    },
    { threshold: 0.5 },
  );
  watch.observe(advert);
}
