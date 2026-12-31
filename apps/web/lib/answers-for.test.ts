import { createElement } from "react";
import { expect, it, vi } from "vitest";
import { useFirstAnswer } from "@/components/answers";
import { answersFor } from "./answers-for";
import type { Get } from "./server-api";

/** Asks for its list, and for the first of the list once it knows it. */
function Part() {
  const list = useFirstAnswer("/me/offers").value as { items: string[] } | undefined;
  const one = useFirstAnswer(list ? `/me/offers/${list.items[0]}` : null).value;
  return createElement("p", null, JSON.stringify(one ?? "waiting"));
}
function Broken(): never {
  throw new Error("only in a browser");
}
const part = createElement(Part);
const asked = (get: Get) => answersFor(part, get).then((text) => JSON.parse(text) as Record<string, unknown>);

it("finds out what a part asks for, also what it asks only after an answer", async () => {
  const get = vi.fn(async (path: string) => (path === "/me/offers" ? { items: ["a"] } : { id: "a" }));
  expect(await asked(get as unknown as Get)).toEqual({ "/me/offers": { items: ["a"] }, "/me/offers/a": { id: "a" } });
  expect(get).toHaveBeenCalledTimes(2);
});

it("leaves what was refused to the browser and does not ask twice", async () => {
  const get = vi.fn(async () => {
    throw new Error("refused");
  });
  expect(await asked(get as unknown as Get)).toEqual({});
  expect(get).toHaveBeenCalledTimes(1);
});

it("asks for nothing when the page is wanted without answers", async () => {
  const get = vi.fn();
  const request = new Request("http://site.example/en/account", { headers: { "x-answers": "none" } });
  expect(await answersFor(part, get as unknown as Get, request)).toBe("{}");
  expect(get).not.toHaveBeenCalled();
});

it("does not hold up the page for a slow answer", async () => {
  const from = Date.now();
  expect(await asked((() => new Promise(() => {})) as unknown as Get)).toEqual({});
  expect(Date.now() - from).toBeLessThan(2000);
});

it("sends the page without answers when the part cannot be drawn on the server", async () => {
  expect(await answersFor(createElement(Broken), (async () => ({})) as unknown as Get)).toBe("{}");
});
