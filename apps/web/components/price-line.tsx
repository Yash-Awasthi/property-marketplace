import { useId } from "react";
import styles from "./price-line.module.css";

export interface PricePoint {
  /** Places the point on the line of time. */
  time: number;
  value: number;
  when: string;
  text: string;
}

/** Prices over time. The figures at both ends are written out, and the table beside it holds the rest. */
export function PriceLine({ label, points, steps }: { label: string; points: PricePoint[]; steps?: boolean }) {
  const shade = useId();
  const [first, last] = [points[0], points.at(-1)];
  if (!first || !last || first === last) return null;
  const values = points.map(({ value }) => value);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const room = (high - low) * 0.25 || high * 0.1 || 1;
  const x = (time: number) => ((time - first.time) / (last.time - first.time || 1)) * 100;
  const y = (value: number) => 100 - ((value - low + room) / (high - low + 2 * room)) * 100;
  // An asked price holds until it changes, so it moves in steps.
  const line = points
    .map((point, index) => {
      const [across, up] = [x(point.time).toFixed(2), y(point.value).toFixed(2)];
      return index ? `${steps ? `H${across}V${up}` : `L${across} ${up}`}` : `M${across} ${up}`;
    })
    .join("");
  return (
    <figure className={styles.chart}>
      <div className={styles.field} role="img" aria-label={label}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={shade} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#9d2149" stopOpacity="0.2" />
              <stop offset="1" stopColor="#9d2149" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path className={styles.rule} d="M0 100H100" />
          <path d={`${line}V100H0Z`} fill={`url(#${shade})`} />
          <path className={styles.line} d={line} />
        </svg>
        {points.map((point) => (
          <span
            key={`${point.time}-${point.value}`}
            className={styles.dot}
            title={`${point.when}: ${point.text}`}
            style={{ left: `${x(point.time)}%`, top: `${y(point.value)}%` }}
          />
        ))}
      </div>
      <figcaption className={styles.ends}>
        {[first, last].map((point) => (
          <div key={point.time}>
            <strong>{point.text}</strong>
            <span>{point.when}</span>
          </div>
        ))}
      </figcaption>
    </figure>
  );
}
