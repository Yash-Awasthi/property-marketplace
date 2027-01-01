import { compileFunction } from "node:vm";
import { afterEach, expect, test, vi } from "vitest";
import { chooseTheme, chosenTheme, isBlack, THEME_SCRIPT } from "./theme";

afterEach(() => vi.unstubAllGlobals());

/** A browser with this much of a page. `kept` is null where it stores nothing. */
function browser(kept: string | null | undefined, dark = false) {
  const store = new Map<string, string>(kept ? [["theme", kept]] : []);
  const refuse = () => {
    throw new Error("denied");
  };
  const listeners = new Map<string, () => void>();
  const page = { dataset: {} as Record<string, string> };
  const colour = { content: "" };
  const screen = { matches: dark, addEventListener: (_: string, act: () => void) => listeners.set("screen", act) };
  const localStorage =
    kept === null
      ? { getItem: refuse, setItem: refuse, removeItem: refuse }
      : {
          getItem: (name: string) => store.get(name) ?? null,
          setItem: (name: string, value: string) => void store.set(name, value),
          removeItem: (name: string) => void store.delete(name),
        };
  vi.stubGlobal("localStorage", localStorage);
  vi.stubGlobal("document", { documentElement: page, querySelector: () => colour });
  vi.stubGlobal("matchMedia", () => screen);
  vi.stubGlobal("addEventListener", (name: string, act: () => void) => listeners.set(name, act));
  vi.stubGlobal("dispatchEvent", (event: Event) => listeners.get(event.type)?.());
  compileFunction(THEME_SCRIPT)();
  return { page, colour, screen, store, turn: () => listeners.get("screen")!() };
}

test.each([
  ["nothing was chosen", undefined, true, false],
  ["light was chosen", "light", true, false],
  ["black was chosen", "black", false, true],
  ["the device is dark and decides", "device", true, true],
  ["the device is light and decides", "device", false, false],
  ["something unknown is kept", "purple", true, false],
  ["the browser keeps nothing", null, true, false],
])("when %s, a page opens as it should", (_, kept, dark, black) => {
  const { page, colour } = browser(kept, dark);
  expect(page.dataset.theme).toBe(black ? "black" : undefined);
  expect(colour.content).toBe(black ? "#000000" : "#7d1538");
  expect(isBlack()).toBe(black);
});

test("a choice shows at once and is kept, and light leaves nothing behind", () => {
  const { store } = browser(undefined);
  expect(chosenTheme()).toBe("light");
  expect(chooseTheme("black")).toBe(true);
  expect([isBlack(), chosenTheme(), store.get("theme")]).toEqual([true, "black", "black"]);
  expect(chooseTheme("light")).toBe(true);
  expect([isBlack(), chosenTheme(), store.size]).toEqual([false, "light", 0]);
});

test("the page follows the device when it turns dark", () => {
  const { screen, turn } = browser("device");
  expect(isBlack()).toBe(false);
  screen.matches = true;
  turn();
  expect(isBlack()).toBe(true);
});

test("a choice that cannot be kept is refused", () => {
  browser(null);
  expect(chosenTheme()).toBe("light");
  expect(chooseTheme("black")).toBe(false);
  expect(isBlack()).toBe(false);
});
