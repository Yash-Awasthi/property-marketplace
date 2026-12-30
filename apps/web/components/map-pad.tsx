"use client";

import { type PointerEvent, useEffect, useRef } from "react";
import { pick } from "@/lib/pick";
import { scale } from "@/lib/scale";
import type { Language } from "@/lib/site";
import { Icon } from "./icon";
import styles from "./map.module.css";

/** How far the dot leaves the middle, in pixels. */
const REACH = 34;
/** Pixels in a second with the dot pushed all the way. */
const FASTEST = 640;
const HOLD_MS = 280;

/**
 * Four ways to press and a dot to push. A short press is one step and a long one keeps going. The dot goes any way, and
 * faster the further it is pushed.
 */
export function MapPad({
  lang,
  fine,
  onStep,
  onSlide,
  onRest,
}: {
  lang: Language;
  /** Slower, for placing a pin. */
  fine: boolean;
  onStep: (east: number, north: number) => void;
  /** Called with each frame, in pixels of the screen. */
  onSlide: (right: number, down: number) => void;
  onRest: () => void;
}) {
  const t = pick(lang);
  const dot = useRef<HTMLSpanElement>(null);
  const speed = useRef<[number, number]>([0, 0]);
  const frame = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** A long press ends with a click, which is no step of its own. */
  const held = useRef(false);
  const from = useRef<[number, number] | null>(null);
  const latest = useRef({ onSlide, onRest });
  latest.current = { onSlide, onRest };

  const go = () => {
    if (frame.current) return;
    let before = performance.now();
    const step = (now: number) => {
      // A page that was asleep must not jump.
      const seconds = Math.min(now - before, 50) / 1000;
      before = now;
      const [x, y] = speed.current;
      if (x || y) latest.current.onSlide(x * seconds, y * seconds);
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };
  const rest = () => {
    clearTimeout(timer.current);
    if (!frame.current) return;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    speed.current = [0, 0];
    latest.current.onRest();
  };
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      cancelAnimationFrame(frame.current);
    },
    [],
  );

  const way = (name: string, east: number, north: number) => (
    <button
      type="button"
      aria-label={name}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        held.current = false;
        timer.current = setTimeout(() => {
          held.current = true;
          const pace = FASTEST * (fine ? 0.2 : 0.7);
          speed.current = [east * pace, -north * pace];
          go();
        }, HOLD_MS);
      }}
      onPointerUp={rest}
      onPointerLeave={rest}
      onPointerCancel={rest}
      onContextMenu={(event) => event.preventDefault()}
      onClick={(event) => {
        if (event.detail && held.current) return;
        onStep(east, north);
      }}
    >
      <Icon name="caret-right" size={20} />
    </button>
  );

  const pull = (event: PointerEvent) => {
    if (!from.current) return;
    const [x, y] = [(event.clientX - from.current[0]) / scale(), (event.clientY - from.current[1]) / scale()];
    const far = Math.hypot(x, y);
    const near = far > REACH ? REACH / far : 1;
    dot.current!.style.transform = `translate(${x * near}px, ${y * near}px)`;
    // The first pixels do nothing, so that a resting finger does not drift. Then it starts slowly.
    const push = Math.max(0, Math.min(far, REACH) - 3) / (REACH - 3);
    const pace = far ? (push ** 1.6 * FASTEST * (fine ? 0.4 : 1)) / far : 0;
    speed.current = [x * pace, y * pace];
  };
  const drop = () => {
    if (!from.current) return;
    from.current = null;
    delete dot.current!.dataset.held;
    dot.current!.style.transform = "";
    rest();
  };

  return (
    <div className={styles.ways}>
      {way(t("Move north", "उत्तर की ओर खिसकाएँ"), 0, 1)}
      {way(t("Move south", "दक्षिण की ओर खिसकाएँ"), 0, -1)}
      {way(t("Move west", "पश्चिम की ओर खिसकाएँ"), -1, 0)}
      {way(t("Move east", "पूर्व की ओर खिसकाएँ"), 1, 0)}
      {/* The four buttons do the same for a keyboard. */}
      <span
        ref={dot}
        className={styles.dot}
        aria-hidden="true"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          event.currentTarget.dataset.held = "";
          from.current = [event.clientX, event.clientY];
          go();
        }}
        onPointerMove={pull}
        onPointerUp={drop}
        onPointerCancel={drop}
        onContextMenu={(event) => event.preventDefault()}
      />
    </div>
  );
}
