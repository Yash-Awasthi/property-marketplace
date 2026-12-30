import type { Copy } from "@/lib/copy";
import { pick } from "@/lib/pick";
import { type Language, SITE_NAME } from "@/lib/site";
import styles from "./chrome.module.css";
import ui from "./ui.module.css";

/** Plain HTML. src/page.ts puts the account and the other language right in the browser. */
export function Header({ copy, lang, path = "" }: { copy: Copy; lang: Language; path?: string }) {
  const other = lang === "en" ? "hi" : "en";
  const t = pick(lang);
  const links: [string, string][] = [
    ["search?intent=buy", copy.nav.buy],
    ["search?intent=rent", copy.nav.rent],
    ["projects", t("Projects", "प्रोजेक्ट")],
    ["commercial", t("Commercial", "व्यावसायिक")],
    ["prices", t("Prices", "कीमतें")],
    ["tools", t("Tools", "टूल")],
    ["list", copy.nav.list],
  ];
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
          {links.map(([href, name]) => (
            <a key={href} className={styles.minor} href={`/${lang}/${href}`}>
              {name}
            </a>
          ))}
          <a href={`/${lang}/sign-in`} data-account={styles.account} data-count={styles.count} data-hidden={ui.hidden}>
            {t("Sign in", "साइन इन")}
          </a>
          <a href={`/${other}${path}`} hrefLang={other} lang={other} data-other-language="">
            {copy.nav.otherLanguage}
          </a>
          <details className={styles.menu}>
            <summary>{t("Menu", "मेन्यू")}</summary>
            <div>
              {links.map(([href, name]) => (
                <a key={href} href={`/${lang}/${href}`}>
                  {name}
                </a>
              ))}
            </div>
          </details>
        </nav>
        <div className={styles.holder} data-restriction="" />
      </header>
    </>
  );
}

export function Footer({ copy, lang }: { copy: Copy; lang: Language }) {
  const t = pick(lang);
  const links: [string, string][] = [
    ["search?intent=buy", copy.nav.buy],
    ["search?intent=rent", copy.nav.rent],
    ["projects", t("Projects", "प्रोजेक्ट")],
    ["commercial", t("Commercial", "व्यावसायिक")],
    ["prices", t("Prices by locality", "इलाके के हिसाब से कीमत")],
    ["tools", t("Tools", "टूल")],
    ["rera", t("Check RERA", "रेरा जाँचें")],
    ["list", copy.nav.list],
    ["guides", t("Guides", "मार्गदर्शन")],
    ["trust", t("Trust report", "भरोसा रिपोर्ट")],
    ["listing-prices", t("What a listing costs", "लिस्टिंग की कीमत")],
    ["help", t("Help", "मदद")],
    ["report", t("Report a problem", "शिकायत करें")],
    ["legal/terms", t("Terms", "शर्तें")],
    ["legal/privacy", t("Privacy", "निजता")],
    ["legal/ranking", t("How results are ordered", "नतीजों का क्रम")],
    ["legal/grievance", t("Complaints policy", "शिकायत नीति")],
  ];
  return (
    <footer className={styles.footer}>
      <nav aria-label={t("More", "और")}>
        {links.map(([href, name]) => (
          <a key={href} href={`/${lang}/${href}`}>
            {name}
          </a>
        ))}
      </nav>
      <p>
        <strong>{SITE_NAME}</strong> {copy.footer.about}
      </p>
      <p>{copy.footer.emergency}</p>
    </footer>
  );
}
