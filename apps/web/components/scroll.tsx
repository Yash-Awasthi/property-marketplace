import type { ReactNode } from "react";
import ui from "./ui.module.css";

/** Wide content that scrolls sideways by itself. It takes focus, so arrow keys can move it. */
export function Scroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a part that scrolls must be reachable with the keyboard
    <section className={ui.scroll} tabIndex={0} aria-label={label}>
      {children}
    </section>
  );
}
