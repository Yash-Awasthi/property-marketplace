/** The drawn land on the home page: a plot under the pointer or finger rises, and a press opens real ones of its kind. */

import type { LandMapText } from "@/components/land-map";
import { draw, makeLand, makeView, type Plot, type PlotKind, pickFirst, plotAt, toScreen, type View } from "@/lib/land";
import { scale } from "@/lib/scale";

const LIFT_MS = 320;
const GROW_MS = 1500;
/** What each kind is called in a search. */
const TYPES: Record<PlotKind, string> = {
  field: "farmland",
  pond: "farmland",
  plot: "plot",
  house: "home",
  building: "building",
};
const ease = (t: number) => 1 - (1 - t) ** 3;

function start(land: HTMLElement, element: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
  const text: LandMapText = JSON.parse(land.dataset.text!);
  const locale = land.dataset.locale!;
  const card = land.querySelector<HTMLElement>("[data-card]")!;
  const said = land.querySelector<HTMLElement>("[aria-live]")!;
  const about = ({ kind, squareFeet }: Plot) => {
    const size =
      kind === "field" || kind === "pond"
        ? `${(squareFeet / 43560).toLocaleString(locale, { maximumFractionDigits: 2 })} ${text.acres}`
        : `${squareFeet.toLocaleString(locale)} ${text.squareFeet}`;
    return `${text.kinds[kind]}, ${size}`;
  };
  const link = card.querySelector("a")!;
  const show = (plot: Plot) => {
    card.hidden = false;
    link.href = `/${document.documentElement.lang}/search?intent=buy&type=${TYPES[plot.kind]}`;
    link.textContent = text.see[plot.kind];
    card.querySelector("strong")!.textContent = about(plot);
  };

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const plots = makeLand();
  const raised = new Map<Plot, number>();
  let view: View = makeView(1, 1);
  let current: Plot | undefined;
  let growth = still.matches ? 1 : 0;
  let frame = 0;
  let last = 0;

  const placeCard = () => {
    if (!current) return;
    const [x, y] = toScreen(current.centre, 34 + current.height, view);
    const half = card.offsetWidth / 2 + 12;
    const left = Math.min(Math.max(x, half), view.width - half);
    card.style.transform = `translate(${left}px, ${y - 14}px) translate(-50%, -100%)`;
  };

  const tick = (now: number) => {
    const step = last ? Math.min(now - last, 50) : 16;
    last = now;
    let moving = false;
    if (growth < 1) {
      growth = Math.min(1, growth + step / GROW_MS);
      moving = true;
    }
    if (current && !raised.has(current)) raised.set(current, 0);
    for (const [plot, amount] of raised) {
      const goal = plot === current ? 1 : 0;
      const change = still.matches ? 1 : step / LIFT_MS;
      const value = goal ? Math.min(1, amount + change) : Math.max(0, amount - change);
      if (value === 0 && !goal) raised.delete(plot);
      else raised.set(plot, value);
      if (value !== goal) moving = true;
    }
    const shown = new Map([...raised].map(([plot, amount]) => [plot, ease(amount)] as const));
    draw(ctx, plots, view, { growth, raised: shown });
    frame = moving ? requestAnimationFrame(tick) : 0;
    if (!moving) last = 0;
  };
  const redraw = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };
  const choose = (plot: Plot | undefined) => {
    if (!plot || plot === current) return;
    current = plot;
    show(plot);
    redraw();
    requestAnimationFrame(placeCard);
  };

  // Steps through the plots of one kind that are in sight, nearest the middle of the land first.
  const next = (kind: PlotKind) => {
    const middle = [view.width / 2, view.height * 0.65] as const;
    const away = (plot: Plot) => {
      const [x, y] = toScreen(plot.centre, 0, view);
      return Math.hypot(x - middle[0], y - middle[1]);
    };
    const seen = plots
      .filter((plot) => {
        const [x, y] = toScreen(plot.centre, 0, view);
        return plot.kind === kind && x > 0 && x < view.width && y > view.height * 0.3 && y < view.height;
      })
      .sort((a, b) => away(a) - away(b));
    choose(seen[(current ? seen.indexOf(current) + 1 : 0) % seen.length]);
  };

  const resize = new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = element;
    const density = Math.min(devicePixelRatio, 2);
    element.width = Math.round(width * density);
    element.height = Math.round(height * density);
    ctx.setTransform(density, 0, 0, density, 0, 0);
    view = makeView(width, height);
    choose(current ?? pickFirst(plots, view));
    redraw();
    requestAnimationFrame(placeCard);
  });
  resize.observe(element);
  new MutationObserver(redraw).observe(document.documentElement, { attributeFilter: ["data-theme"] });

  const point = (event: MouseEvent) => {
    const box = element.getBoundingClientRect();
    const found = plotAt(plots, (event.clientX - box.left) / scale(), (event.clientY - box.top) / scale(), view);
    return event.clientY - box.top > box.height * 0.3 ? found : undefined;
  };
  element.addEventListener("pointermove", (event) => {
    if (event.pointerType === "mouse") choose(point(event));
  });
  // A finger has to see first what it chose: the second press on the same plot opens it.
  element.addEventListener("click", (event) => {
    const found = point(event);
    if (found && found === current) link.click();
    else choose(found);
  });

  for (const button of land.querySelectorAll<HTMLButtonElement>("button[data-kind]")) {
    button.addEventListener("click", () => {
      next(button.dataset.kind as PlotKind);
      if (current) said.textContent = `${about(current)}. ${text.sellers} ${text.example}`;
    });
  }
}

const land = document.querySelector<HTMLElement>("[data-land]");
const canvas = land?.querySelector("canvas");
const pen = canvas?.getContext("2d", { alpha: false });
if (land && canvas && pen) start(land, canvas, pen);
