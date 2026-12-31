import { afterEach, beforeEach, expect, it, vi } from "vitest";

const told = vi.fn();

async function load() {
  vi.resetModules();
  return import("./kept-answers");
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", {});
  vi.stubGlobal("navigator", { serviceWorker: { controller: { postMessage: told } } });
  told.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("keeps an answer for three minutes and is sure of it for ten seconds", async () => {
  const { isSure, keepAnswer, keptAnswer } = await load();
  keepAnswer("/me/offers", { items: [1] });
  expect(keptAnswer("/me/offers")).toEqual({ items: [1] });
  expect(isSure("/me/offers")).toBe(true);
  vi.advanceTimersByTime(10_001);
  expect(isSure("/me/offers")).toBe(false);
  expect(keptAnswer("/me/offers")).toEqual({ items: [1] });
  vi.advanceTimersByTime(170_000);
  expect(keptAnswer("/me/offers")).toBeUndefined();
});

it("forgets everything after a change, also in the pages of the service worker", async () => {
  const { keepAnswer, keptAnswer, somethingChanged } = await load();
  keepAnswer("/me/offers", 1);
  somethingChanged("/offers/1/price");
  expect(keptAnswer("/me/offers")).toBeUndefined();
  expect(told).toHaveBeenCalledWith({ forget: true });
});

it("does not keep an answer that was asked for before a change", async () => {
  const { changesSoFar, keepAnswer, keptAnswer, somethingChanged } = await load();
  const asked = changesSoFar();
  somethingChanged("/offers/1/price");
  keepAnswer("/me/offers", "old", asked);
  expect(keptAnswer("/me/offers")).toBeUndefined();
});

it("forgets nothing for a seen advert or a part of a file", async () => {
  const { keepAnswer, keptAnswer, somethingChanged } = await load();
  keepAnswer("/me", 1);
  for (const path of ["/adverts/1/view", "/uploads/media/1", "/map-loads"]) somethingChanged(path);
  expect(keptAnswer("/me")).toBe(1);
  expect(told).not.toHaveBeenCalled();
});

it("keeps nothing on the server, where the next answer may be for somebody else", async () => {
  vi.unstubAllGlobals();
  const { keepAnswer, keptAnswer } = await load();
  keepAnswer("/me", { name: "Somebody" });
  expect(keptAnswer("/me")).toBeUndefined();
});
