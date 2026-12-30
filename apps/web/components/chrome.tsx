import type { Copy } from "@/lib/copy";
import { pick } from "@/lib/pick";
import { type Language, SITE_NAME } from "@/lib/site";
import styles from "./chrome.module.css";
import { type Budgets, menusOf } from "./menus";
import ui from "./ui.module.css";

/** Plain HTML. src/page.ts puts the account and the other language right in the browser. */
export function Header({
  copy,
  lang,
  path = "",
  usual,
}: {
  copy: Copy;
  lang: Language;
  path?: string;
  usual?: Budgets | undefined;
}) {
  const other = lang === "en" ? "hi" : "en";
  const t = pick(lang);
  const menus = menusOf(lang, usual);
  /** One open group closes the others that have the same name. */
  const groups = (name: string, style: string | undefined) =>
    menus.map((menu) => (
      <details key={menu.key} name={name} className={style} data-menu="">
        <summary>{menu.name}</summary>
        <div>
          {menu.links.map(([href, text]) => (
            <a key={href} href={`/${lang}/${href}`}>
              {text}
            </a>
          ))}
        </div>
      </details>
    ));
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
          {groups("menu", styles.group)}
          <a href={`/${lang}/sign-in`} data-account={styles.account} data-count={styles.count} data-hidden={ui.hidden}>
            {t("Sign in", "साइन इन")}
          </a>
          <a href={`/${other}${path}`} hrefLang={other} lang={other} data-other-language="">
            {copy.nav.otherLanguage}
          </a>
          <details className={styles.menu} data-menu="">
            <summary>{t("Menu", "मेन्यू")}</summary>
            <div>{groups("menu-phone", styles.step)}</div>
          </details>
        </nav>
        <div className={styles.holder} data-restriction="" />
      </header>
    </>
  );
}

/** What is needed most, within reach of the thumb. It ends with the page, so it never covers the last line. */
export function BottomBar({ lang }: { lang: Language }) {
  const t = pick(lang);
  const links = [
    ["search", t("Search", "खोजें"), "M10 4a6 6 0 1 1 0 12 6 6 0 0 1 0-12Zm4.500 10.500L20 20"],
    ["account/saved", t("Saved", "सहेजे"), "M12 20 5 13a4.500 4.500 0 0 1 7-5.500A4.500 4.500 0 0 1 19 13Z"],
    ["list", t("List", "डालें"), "M12 5v14M5 12h14"],
    ["account/messages", t("Messages", "संदेश"), "M4 5h16v11H9l-5 4Z"],
    ["account", t("Account", "खाता"), "M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8ZM5 20a7 7 0 0 1 14 0"],
  ] as const;
  return (
    <nav className={styles.bar} data-bar="" aria-label={t("Quick links", "झटपट लिंक")}>
      {links.map(([href, name, path]) => (
        <a key={href} href={`/${lang}/${href}`}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path d={path} />
          </svg>
          {name}
        </a>
      ))}
    </nav>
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
    ["feedback", t("Tell us what you think", "अपनी राय दें")],
    ["report", t("Report a problem", "शिकायत करें")],
    ["legal/terms", t("Terms", "शर्तें")],
    ["legal/privacy", t("Privacy", "निजता")],
    ["legal/ranking", t("How results are ordered", "नतीजों का क्रम")],
    ["legal/fair", t("Fair design", "निष्पक्ष डिज़ाइन")],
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
