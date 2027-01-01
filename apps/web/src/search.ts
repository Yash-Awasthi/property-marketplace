import "./adverts";
import { followAddress } from "@/lib/follow-address";
import { parseMoney } from "@/lib/format";
import { pick } from "@/lib/pick";
import { rememberSearch } from "@/lib/recent-searches";
import type { Language } from "@/lib/site";

function point() {
  const now = new URLSearchParams(location.search);
  for (const link of document.querySelectorAll<HTMLAnchorElement>("a[data-kept-link]")) {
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
document.addEventListener("new-cards", point);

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

const { searched } = document.querySelector<HTMLElement>("[data-searched]")?.dataset ?? {};
if (searched) rememberSearch({ path: location.pathname.slice(3) + location.search, name: searched });

/** How many the changed filters would leave, on the button that applies them. */
const form = document.querySelector<HTMLFormElement>("form[data-search]");
const apply = [...(form?.querySelectorAll<HTMLButtonElement>("[data-live-count]") ?? [])];
if (form && apply.length) {
  const t = pick(document.documentElement.lang as Language);
  const usual = apply.map((button) => button.textContent);
  const firstPlace = new FormData(form).get("place");
  let timer = 0;
  let request: AbortController | undefined;
  const count = async () => {
    request?.abort();
    request = new AbortController();
    const given = new FormData(form);
    const query = new URLSearchParams(JSON.parse(form.dataset.search!));
    const { elements } = form;
    for (const name of new Set([...elements].map((field) => (field as HTMLInputElement).name))) {
      if (!name || ["city", "cityWas", "q", "place", "view", "at", "saved", "sort"].includes(name)) continue;
      const value = (given.getAll(name) as string[]).filter(Boolean).join(",");
      if (name === "minPrice" || name === "maxPrice") {
        const paise = value && parseMoney(value);
        if (paise === null) return;
        query.set(name, String(paise));
      } else query.set(name, name === "intent" && value === "buy" ? "sale" : value === "any" ? "" : value);
    }
    for (const [name, value] of Array.from(query)) if (!value) query.delete(name);
    const reply = await fetch(`/v1/search?${query}`, { signal: request.signal }).catch(() => null);
    if (!reply?.ok) return;
    const { total, more } = (await reply.json()) as { total: number; more: boolean };
    const text = t(
      `Show ${total}${more ? "+" : ""} ${total === 1 ? "property" : "properties"}`,
      `${total}${more ? "+" : ""} संपत्ति दिखाएँ`,
    );
    for (const button of apply) button.textContent = text;
  };
  form.addEventListener("input", () => {
    clearTimeout(timer);
    for (const [index, button] of apply.entries()) button.textContent = usual[index]!;
    // Another place is looked up by the page itself.
    if (new FormData(form).get("place") === firstPlace) timer = window.setTimeout(count, 450);
  });
}

/** The property under the pointer stands out on the map. */
let marked: Element | null = null;
document.addEventListener("pointerover", ({ target }) => {
  const id = (target as Element).closest<HTMLElement>("[data-card]")?.dataset.card;
  const pin = id ? document.querySelector(`[data-pin="${id}"]`) : null;
  if (pin === marked) return;
  marked?.removeAttribute("data-near");
  pin?.setAttribute("data-near", "");
  marked = pin;
});
