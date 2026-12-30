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

/** The position is asked for only after a tap or a search that says so, and rounded to about 500 metres. */
const nearMe = document.querySelector<HTMLAnchorElement>("a[data-near-me]");
function askPosition() {
  const go = new URL(nearMe!.href);
  go.searchParams.delete("nearme");
  const refused = () => {
    document.querySelector<HTMLElement>("[data-near-me-fault]")!.hidden = false;
    // The field for a place lies in the panel that is closed on a phone.
    const panel = document.querySelector<HTMLElement>("button[aria-controls='search-filters']");
    if (panel?.ariaExpanded === "false") panel.click();
    document.querySelector<HTMLElement>("#search-place")?.focus();
  };
  if (!navigator.geolocation) return refused();
  const round = (degrees: number) => (Math.round(degrees * 200) / 200).toFixed(3);
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      go.searchParams.set("near", `${round(coords.longitude)},${round(coords.latitude)}`);
      go.searchParams.set("within", "5");
      location.assign(go);
    },
    refused,
    { timeout: 15_000, maximumAge: 60_000 },
  );
}
nearMe?.addEventListener("click", (event) => {
  event.preventDefault();
  askPosition();
});
if (nearMe?.dataset.nearMe === "now") askPosition();

const distance = document.querySelector<HTMLFormElement>("form[data-distance]");
const radius = distance?.querySelector<HTMLInputElement>("input[type=range]");
radius?.addEventListener("input", () => {
  distance!.querySelector("output")!.value = radius.value;
});
radius?.addEventListener("change", () => distance!.requestSubmit());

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
