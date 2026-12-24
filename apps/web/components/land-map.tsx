"use client";

import { useEffect, useRef, useState } from "react";
import { draw, makeLand, makeView, type Plot, type PlotKind, pickFirst, plotAt, toScreen, type View } from "@/lib/land";
import styles from "./land-map.module.css";

export interface LandMapText {
  label: string;
  hint: string;
  example: string;
  sellers: string;
  kinds: Record<PlotKind, string>;
  squareFeet: string;
  acres: string;
}

const LIFT_MS = 320;
const GROW_MS = 1500;
const ease = (t: number) => 1 - (1 - t) ** 3;

export function LandMap({ text, locale }: { text: LandMapText; locale: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState<Plot>();
  const [asked, setAsked] = useState(false);
  const next = useRef<(kind: PlotKind) => void>(undefined);

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d", { alpha: false });
    if (!element || !ctx) return;

    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const plots = makeLand();
    const raised = new Map<Plot, number>();
    let view: View = makeView(1, 1);
    let current: Plot | undefined;
    let growth = still.matches ? 1 : 0;
    let frame = 0;
    let last = 0;

    const placeCard = () => {
      if (!card.current || !current) return;
      const [x, y] = toScreen(current.centre, 34 + current.height, view);
      const half = card.current.offsetWidth / 2 + 12;
      const left = Math.min(Math.max(x, half), view.width - half);
      card.current.style.transform = `translate(${left}px, ${y - 14}px) translate(-50%, -100%)`;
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
      setChosen(plot);
      redraw();
      requestAnimationFrame(placeCard);
    };

    // Steps through the plots of one kind that are in sight, nearest the middle of the land first.
    next.current = (kind) => {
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

    const point = (event: PointerEvent) => {
      const box = element.getBoundingClientRect();
      const found = plotAt(plots, event.clientX - box.left, event.clientY - box.top, view);
      if (found && event.clientY - box.top > box.height * 0.3) choose(found);
    };
    const hover = (event: PointerEvent) => {
      if (event.pointerType === "mouse") point(event);
    };
    element.addEventListener("pointermove", hover);
    element.addEventListener("click", point as (event: MouseEvent) => void);

    return () => {
      resize.disconnect();
      cancelAnimationFrame(frame);
      element.removeEventListener("pointermove", hover);
      element.removeEventListener("click", point as (event: MouseEvent) => void);
    };
  }, []);

  const size =
    chosen &&
    (chosen.kind === "field" || chosen.kind === "pond"
      ? `${(chosen.squareFeet / 43560).toLocaleString(locale, { maximumFractionDigits: 2 })} ${text.acres}`
      : `${chosen.squareFeet.toLocaleString(locale)} ${text.squareFeet}`);

  return (
    <div className={styles.land}>
      <canvas ref={canvas} className={styles.canvas} role="img" aria-label={text.label} />
      {chosen && (
        <div ref={card} className={styles.card} aria-hidden="true">
          <strong>
            {text.kinds[chosen.kind]}, {size}
          </strong>
          <span>{text.sellers}</span>
          <small>{text.example}</small>
        </div>
      )}
      <p className={styles.hint}>{text.hint}</p>
      <fieldset className={styles.keys}>
        <legend>{text.label}</legend>
        {(Object.keys(text.kinds) as PlotKind[]).map((kind) => (
          <button
            key={kind}
            type="button"
            onClick={() => {
              setAsked(true);
              next.current?.(kind);
            }}
          >
            {text.kinds[kind]}
          </button>
        ))}
      </fieldset>
      <p className={styles.said} aria-live="polite">
        {asked && chosen && `${text.kinds[chosen.kind]}, ${size}. ${text.sellers} ${text.example}`}
      </p>
    </div>
  );
}
