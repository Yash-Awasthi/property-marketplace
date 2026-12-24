import { describe, expect, it } from "vitest";
import { area, contains, makeLand, makeView, pickFirst, plotAt, toScreen } from "./land";

const plots = makeLand();

describe("land", () => {
  it("is the same every time for the same seed", () => {
    expect(makeLand()).toEqual(plots);
    expect(makeLand(1)).not.toEqual(plots);
  });

  it("has real plots of every kind", () => {
    expect(plots.length).toBeGreaterThan(300);
    expect(plots.every((plot) => area(plot.shape) > 0 && plot.squareFeet > 0)).toBe(true);
    expect(new Set(plots.map((plot) => plot.kind))).toEqual(new Set(["field", "pond", "plot", "house", "building"]));
  });

  it("never overlaps two plots", () => {
    for (const plot of plots) {
      expect(plots.filter((other) => contains(other.shape, plot.centre))).toEqual([plot]);
    }
  });

  it.each([
    [1440, 560],
    [375, 440],
  ])("finds the plot under the pointer at %i by %i", (width, height) => {
    const view = makeView(width, height);
    const first = pickFirst(plots, view);
    expect(first?.kind).toBe("house");
    const [x, y] = toScreen(first!.centre, 0, view);
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(width);
    expect(y).toBeLessThan(height);
    expect(plotAt(plots, x, y, view)).toBe(first);
  });
});
