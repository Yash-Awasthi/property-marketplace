"use client";

import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { project, type Spot, unproject } from "@/lib/map-supplier";
import { pick } from "@/lib/pick";
import { between, isSimple, MOST_CORNERS } from "@/lib/ring";
import type { Language } from "@/lib/site";
import { Icon } from "./icon";
import styles from "./shape-editor.module.css";

interface Drag {
  kind: "corner" | "whole";
  index: number;
  x: number;
  y: number;
  from: Spot[];
  moved: boolean;
}

/**
 * A shape over the map. Its corners are dragged, a dot between two corners becomes a corner of its own, and the inside
 * moves all of it. While the pointer is down everything is drawn directly, and React hears of it at the end.
 */
export function ShapeEditor({
  lang,
  ring,
  view,
  follow,
  onChange,
}: {
  lang: Language;
  ring: Spot[];
  view: () => { center: Spot; zoom: number } | undefined;
  /** Calls back whenever the map stands elsewhere. */
  follow: (run: () => void) => () => void;
  onChange: (ring: Spot[]) => void;
}) {
  const t = pick(lang);
  const holder = useRef<HTMLDivElement>(null);
  const live = useRef(ring);
  const drag = useRef<Drag | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const chosen = picked !== null && picked < ring.length ? picked : null;

  const draw = useCallback(() => {
    const box = holder.current;
    const now = view();
    if (!box || !now) return;
    const [left, top] = project(now.center, now.zoom);
    const at = live.current.map((spot) => {
      const [x, y] = project(spot, now.zoom);
      return [x - left + box.clientWidth / 2, y - top + box.clientHeight / 2] as const;
    });
    const line = `M${at.map((point) => point.join(" ")).join("L")}Z`;
    const all = `M0 0H${box.clientWidth}V${box.clientHeight}H0Z`;
    for (const path of box.querySelectorAll("path"))
      path.setAttribute("d", path.dataset.shade === undefined ? line : all + line);
    const put = (element: HTMLElement, x: number, y: number) => {
      element.style.transform = `translate(${x}px, ${y}px)`;
    };
    for (const element of box.querySelectorAll<HTMLElement>("[data-corner]")) {
      const point = at[Number(element.dataset.corner)];
      if (point) put(element, ...point);
    }
    for (const element of box.querySelectorAll<HTMLElement>("[data-middle]")) {
      const index = Number(element.dataset.middle);
      const [one, two] = [at[index], at[(index + 1) % at.length]];
      if (!one || !two) continue;
      put(element, (one[0] + two[0]) / 2, (one[1] + two[1]) / 2);
      // Between two corners that nearly touch there is no room for it.
      element.style.visibility = Math.hypot(one[0] - two[0], one[1] - two[1]) < 64 ? "hidden" : "";
    }
    const tools = box.querySelector<HTMLElement>("[data-tools]");
    const point = tools && at[Number(tools.dataset.tools)];
    if (tools && point) {
      const room = tools.offsetWidth / 2 + 8;
      const below = point[1] < tools.offsetHeight + 40;
      put(
        tools,
        Math.min(box.clientWidth - room, Math.max(room, point[0])) - tools.offsetWidth / 2,
        below ? point[1] + 24 : point[1] - tools.offsetHeight - 24,
      );
    }
    box.toggleAttribute("data-crossed", !isSimple(live.current));
  }, [view]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the tools are placed anew when another corner is chosen
  useLayoutEffect(() => {
    if (!drag.current?.moved) live.current = ring;
    draw();
  }, [ring, chosen, draw]);
  useEffect(() => {
    const stop = follow(draw);
    const size = new ResizeObserver(draw);
    size.observe(holder.current!);
    return () => {
      stop();
      size.disconnect();
    };
  }, [follow, draw]);

  const change = (next: Spot[]) => {
    live.current = next;
    onChange(next);
  };
  /** A new corner after this one, halfway to the next. */
  const add = (index: number) => {
    if (live.current.length >= MOST_CORNERS) return;
    const now = live.current;
    change(now.toSpliced(index + 1, 0, between(now[index]!, now[(index + 1) % now.length]!)));
  };
  const remove = (index: number) => {
    if (live.current.length <= 3) return;
    change(live.current.toSpliced(index, 1));
    setPicked(null);
    holder.current?.querySelector<HTMLElement>(`[data-corner="${Math.max(0, index - 1)}"]`)?.focus();
  };
  const shifted = (spot: Spot, x: number, y: number): Spot => {
    const { zoom } = view()!;
    const [left, top] = project(spot, zoom);
    return unproject(left + x, top + y, zoom);
  };

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || drag.current || !view()) return;
    const target = event.target as Element;
    const corner = target.closest<HTMLElement>("[data-corner]");
    const middle = target.closest<HTMLElement>("[data-middle]");
    if (!corner && !middle && !target.closest("[data-inside]")) return;
    let index = Number(corner?.dataset.corner ?? 0);
    if (middle) {
      index = Number(middle.dataset.middle) + 1;
      if (live.current.length >= MOST_CORNERS) return;
      add(index - 1);
      setPicked(null);
    }
    drag.current = {
      kind: corner || middle ? "corner" : "whole",
      index,
      x: event.clientX,
      y: event.clientY,
      from: live.current,
      moved: false,
    };
    // The holder keeps the pointer, because the dot that was pressed is replaced by a corner.
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent) => {
    const now = drag.current;
    if (!now) return;
    const [x, y] = [event.clientX - now.x, event.clientY - now.y];
    if (!now.moved && Math.hypot(x, y) < 4) return;
    if (!now.moved) holder.current!.dataset.dragging = now.kind;
    now.moved = true;
    live.current =
      now.kind === "whole"
        ? now.from.map((spot) => shifted(spot, x, y))
        : now.from.with(now.index, shifted(now.from[now.index]!, x, y));
    draw();
  };
  const up = (event: PointerEvent) => {
    const now = drag.current;
    if (!now) return;
    drag.current = null;
    delete holder.current!.dataset.dragging;
    if (event.type === "pointercancel") {
      live.current = now.from;
      draw();
    } else if (now.moved) change(live.current);
    else if (now.kind === "corner") setPicked(picked === now.index ? null : now.index);
    else setPicked(null);
  };

  const keys = (event: KeyboardEvent<HTMLElement>, index: number) => {
    const step = event.shiftKey ? 40 : 8;
    const ways: Record<string, [number, number]> = {
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
    };
    const way = ways[event.key];
    if (way) change(live.current.with(index, shifted(live.current[index]!, ...way)));
    else if (event.key === "Delete" || event.key === "Backspace") remove(index);
    else if (event.key === "Escape" && chosen !== null) setPicked(null);
    else return;
    event.preventDefault();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: each corner is a button with keys of its own
    <div
      ref={holder}
      className={styles.holder}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <svg aria-hidden="true">
        <path className={styles.shade} data-shade="" />
        <path className={styles.edge} />
        <path className={styles.area} data-inside="" />
      </svg>
      {ring.map((_, index) => (
        <button
          // biome-ignore lint/suspicious/noArrayIndexKey: a corner is nothing but its place in the row
          key={`middle-${index}`}
          type="button"
          className={styles.middle}
          data-middle={index}
          tabIndex={-1}
          aria-hidden="true"
        />
      ))}
      {ring.map((_, index) => (
        <button
          // biome-ignore lint/suspicious/noArrayIndexKey: a corner is nothing but its place in the row
          key={`corner-${index}`}
          type="button"
          className={styles.corner}
          data-corner={index}
          aria-label={t(`Corner ${index + 1} of ${ring.length}`, `${ring.length} में से कोना ${index + 1}`)}
          aria-expanded={chosen === index}
          onKeyDown={(event) => keys(event, index)}
          // A pointer is handled above. This one comes from a key.
          onClick={(event) => event.detail === 0 && setPicked(chosen === index ? null : index)}
        />
      ))}
      {chosen !== null && (
        <div
          className={styles.tools}
          data-tools={chosen}
          role="toolbar"
          aria-label={t(`Corner ${chosen + 1}`, `कोना ${chosen + 1}`)}
        >
          <button
            type="button"
            disabled={ring.length >= MOST_CORNERS}
            onClick={() => {
              add(chosen);
              setPicked(chosen + 1);
            }}
          >
            <Icon name="plus" size={18} />
            {t("Add a corner", "कोना जोड़ें")}
          </button>
          <button type="button" disabled={ring.length <= 3} onClick={() => remove(chosen)}>
            <Icon name="minus" size={18} />
            {t("Remove", "हटाएँ")}
          </button>
        </div>
      )}
    </div>
  );
}
