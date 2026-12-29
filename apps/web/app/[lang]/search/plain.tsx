import type { ReactNode } from "react";
import styles from "./search.module.css";

/** A link of the server. src/search.ts lets it take along where the map has been moved to since. */
export function KeptLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} data-kept-link={href}>
      {children}
    </a>
  );
}

/** Without scripts a checkbox opens the panel; src/search.ts makes it a button that says whether it is open. */
export function FilterToggle({ label, open }: { label: string; open: boolean }) {
  return (
    <label className={styles.toggle} data-filter-toggle="">
      <input type="checkbox" defaultChecked={open} />
      {label}
    </label>
  );
}
