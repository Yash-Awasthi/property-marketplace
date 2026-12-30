import type { PlotKind } from "@/lib/land";
import styles from "./land-map.module.css";

export interface LandMapText {
  label: string;
  hint: string;
  example: string;
  sellers: string;
  kinds: Record<PlotKind, string>;
  /** What a press opens. */
  see: Record<PlotKind, string>;
  squareFeet: string;
  acres: string;
}

/** Plain HTML. src/land-map.ts draws in it. */
export function LandMap({ text, locale }: { text: LandMapText; locale: string }) {
  return (
    <div className={styles.land} data-land="" data-text={JSON.stringify(text)} data-locale={locale}>
      <canvas className={styles.canvas} role="img" aria-label={text.label} />
      <div className={styles.card} data-card="" hidden>
        <strong />
        <span>{text.sellers}</span>
        <small>{text.example}</small>
        <a href="#content">{text.see.house}</a>
      </div>
      <p className={styles.hint}>{text.hint}</p>
      <fieldset className={styles.keys}>
        <legend>{text.label}</legend>
        {(Object.keys(text.kinds) as PlotKind[]).map((kind) => (
          <button key={kind} type="button" data-kind={kind}>
            {text.kinds[kind]}
          </button>
        ))}
      </fieldset>
      <p className={styles.said} aria-live="polite" />
    </div>
  );
}
