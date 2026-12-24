import type { Copy } from "@/lib/copy";
import { type Language, SITE_NAME } from "@/lib/site";
import styles from "./chrome.module.css";

export function Header({ copy, lang, path = "" }: { copy: Copy; lang: Language; path?: string }) {
  const other = lang === "en" ? "hi" : "en";
  return (
    <>
      <a className={styles.skip} href="#content">
        {copy.skip}
      </a>
      <header className={styles.header}>
        <a className={styles.logo} href={`/${lang}`}>
          <svg viewBox="0 0 28 28" width="28" height="28" aria-hidden="true">
            <path d="M2 9 13 3l5 9-12 7Z" fill="#8fb65a" />
            <path d="m15 2.500 11 4-4 9-4-1Z" fill="#f2bb30" />
            <path d="m7 20.500 11.500-6.500 7 3-4 9-12-1Z" fill="#0b5d57" />
          </svg>
          {SITE_NAME}
        </a>
        <nav className={styles.nav} aria-label={copy.nav.label}>
          <a className={styles.minor} href={`/${lang}/search?intent=buy`}>
            {copy.nav.buy}
          </a>
          <a className={styles.minor} href={`/${lang}/search?intent=rent`}>
            {copy.nav.rent}
          </a>
          <a href={`/${lang}/list`}>{copy.nav.list}</a>
          <a href={`/${other}${path}`} hrefLang={other} lang={other}>
            {copy.nav.otherLanguage}
          </a>
        </nav>
      </header>
    </>
  );
}

export function Footer({ copy }: { copy: Copy }) {
  return (
    <footer className={styles.footer}>
      <p>
        <strong>{SITE_NAME}</strong> {copy.footer.about}
      </p>
      <p>{copy.footer.emergency}</p>
    </footer>
  );
}
