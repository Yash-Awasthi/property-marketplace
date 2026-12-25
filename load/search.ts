import { type Ask, any, type People } from "./run.ts";

const TYPES = ["flat", "home", "plot", "farmland", "commercial_unit", "home,flat"];

/** Someone who searches: a filter, often a second page, or the map. */
export async function search(ask: Ask, { places }: People): Promise<void> {
  const place = any(places);
  const wanted = new URLSearchParams({ intent: Math.random() < 0.7 ? "sale" : "rent" });
  if (Math.random() < 0.7) wanted.set("type", any(TYPES));
  if (Math.random() < 0.4) wanted.set("maxPrice", String(any([20, 50, 80, 150]) * 10_000_000));
  if (Math.random() < 0.2) wanted.set("bedrooms", String(any([1, 2, 3])));

  const how = Math.random();
  if (how < 0.3) {
    const size = any([0.05, 0.2, 1, 6]);
    const { longitude, latitude } = place;
    wanted.set(
      "box",
      [longitude - size, latitude - size, longitude + size, latitude + size].map((n) => n.toFixed(4)).join(),
    );
    const zoom = size > 1 ? 7 : size > 0.2 ? 10 : 13;
    await ask("search map", "GET", `/v1/search/map?zoom=${zoom}&${wanted}`);
    return;
  }
  if (how < 0.6) wanted.set("locality", place.id);
  else if (how < 0.8) {
    // People type before they choose.
    await ask("search suggestions", "GET", `/v1/localities?q=${encodeURIComponent(place.name.slice(0, 5))}`);
    wanted.set("words", place.name.split(" ").slice(0, 2).join(" "));
  }
  if (Math.random() < 0.3) wanted.set("sort", any(["price_low", "price_high", "newest"]));
  await ask(how < 0.6 ? "search place" : how < 0.8 ? "search words" : "search country", "GET", `/v1/search?${wanted}`);
  if (Math.random() < 0.3) await ask("search next page", "GET", `/v1/search?${wanted}&after=20`);
}
