import { afterEach, expect, it, vi } from "vitest";
import { closeOutside } from "./close-outside";

type Press = (event: { clientX: number; clientY: number }) => void;

/** A window from 100 to 200 in both directions. */
function window() {
  const on: Record<string, Press> = {};
  const dialog = {
    setAttribute: vi.fn(),
    close: vi.fn(),
    addEventListener: (name: string, press: Press) => {
      on[name] = press;
    },
    getBoundingClientRect: () => ({ left: 100, right: 200, top: 100, bottom: 200 }),
  };
  closeOutside(dialog as never);
  const press = (from: number, to = from) => {
    on.pointerdown?.({ clientX: from, clientY: 150 });
    on.click?.({ clientX: to, clientY: 150 });
  };
  return { dialog, press, on };
}
const browser = (knows: boolean) => vi.stubGlobal("HTMLDialogElement", { prototype: knows ? { closedBy: "" } : {} });
afterEach(() => vi.unstubAllGlobals());

it("leaves it to a browser that can do it", () => {
  browser(true);
  const { dialog, on } = window();
  expect(dialog.setAttribute).toHaveBeenCalledWith("closedby", "any");
  expect(Object.keys(on)).toEqual([]);
});

it("closes at a press beside the window and not on its own edge", () => {
  browser(false);
  const { dialog, press } = window();
  press(110);
  press(200);
  expect(dialog.close).not.toHaveBeenCalled();
  press(210);
  expect(dialog.close).toHaveBeenCalledTimes(1);
});

it("stays open when words were marked up to the outside", () => {
  browser(false);
  const { dialog, press } = window();
  press(150, 250);
  press(250, 150);
  expect(dialog.close).not.toHaveBeenCalled();
});
