import type { Copy } from "@/lib/copy";
import { pick } from "@/lib/pick";
import { type Language, SITE_NAME } from "@/lib/site";
import styles from "./chrome.module.css";
import { Icon } from "./icon";
import type { IconName } from "./icon-names";
import { type Budgets, menusOf } from "./menus";
import ui from "./ui.module.css";

/** A house drawn as its own floor plan. */
export const Logo = () => (
  <svg viewBox="0 0 32 32" width="34" height="34" aria-hidden="true">
    <rect width="32" height="32" rx="9" fill="var(--brand)" />
    <path d="M7.5 14.5 16 7.5l8.5 7V24.5h-17Z" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinejoin="round" />
    <path
      d="M16 24.5V20M16 16v-1.5M16 16h8.5"
      fill="none"
      stroke="var(--gold)"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);

/** Plain HTML. src/page.ts puts the account and the other language right in the browser. */
export function Header({
  copy,
  lang,
  path = "",
  usual,
  staff,
}: {
  copy: Copy;
  lang: Language;
  path?: string;
  usual?: Budgets | undefined;
  /** The control panel leaves out what is for visitors. */
  staff?: boolean | undefined;
}) {
  const other = lang === "en" ? "hi" : "en";
  const t = pick(lang);
  const menus = menusOf(lang, usual);
  /** One open group closes the others that have the same name. */
  const groups = (name: string, style: string | undefined) =>
    menus.map((menu) => (
      <details key={menu.key} name={name} className={style} data-key={menu.key} data-menu="">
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
      <div className={styles.place} data-header="">
        <header className={styles.header}>
          <a className={styles.logo} href={`/${lang}`}>
            <Logo />
            {SITE_NAME}
          </a>
          {staff && <span className={styles.panel}>{t("Control panel", "कंट्रोल पैनल")}</span>}
          <nav className={styles.nav} aria-label={copy.nav.label}>
            {staff ? <a href={`/${lang}`}>{t("See the site", "साइट देखें")}</a> : groups("menu", styles.group)}
            <a
              href={`/${lang}/sign-in`}
              data-account={styles.account}
              data-count={styles.count}
              data-hidden={ui.hidden}
            >
              <span>{t("Sign in", "साइन इन")}</span>
            </a>
            <a href={`/${other}${path}`} hrefLang={other} lang={other} data-other-language="">
              {copy.nav.otherLanguage}
            </a>
            {!staff && (
              <details className={styles.menu} data-menu="">
                <summary>
                  <Icon name="list" />
                  <span>{t("Menu", "मेन्यू")}</span>
                </summary>
                <div>{groups("menu-phone", styles.step)}</div>
              </details>
            )}
          </nav>
          <div className={styles.holder} data-restriction="" />
        </header>
      </div>
    </>
  );
}

/** What is needed most, within reach of the thumb. It ends with the page, so it never covers the last line. */
export function BottomBar({ lang }: { lang: Language }) {
  const t = pick(lang);
  const links: [string, string, IconName][] = [
    ["search", t("Search", "खोजें"), "magnifying-glass"],
    ["account/saved", t("Saved", "सहेजी हुई"), "heart"],
    ["list", t("List", "डालें"), "plus"],
    ["account/messages", t("Messages", "संदेश"), "chat-circle"],
    ["account", t("Account", "खाता"), "user-circle"],
  ];
  return (
    <nav className={styles.bar} data-bar="" aria-label={t("Quick links", "झटपट लिंक")}>
      {links.map(([href, name, icon]) => (
        <a key={href} href={`/${lang}/${href}`}>
          <Icon name={icon} />
          {name}
        </a>
      ))}
    </nav>
  );
}

/** The police, and the national line for fraud with money. */
const EMERGENCY = ["112", "1930"];

export function Footer({ copy, lang }: { copy: Copy; lang: Language }) {
  const t = pick(lang);
  const groups: { name: string; links: [string, string][] }[] = [
    {
      name: t("Find a property", "संपत्ति खोजें"),
      links: [
        ["search?intent=buy", copy.nav.buy],
        ["search?intent=rent", copy.nav.rent],
        ["projects", t("Projects", "प्रोजेक्ट")],
        ["commercial", t("Commercial", "व्यावसायिक")],
        ["prices", t("Prices by locality", "इलाके के हिसाब से कीमत")],
        ["tools", t("Tools", "टूल")],
      ],
    },
    {
      name: t("Sell and decide safely", "सुरक्षित बेचें और चुनें"),
      links: [
        ["list", copy.nav.list],
        ["listing-prices", t("What a listing costs", "लिस्टिंग का शुल्क")],
        ["guides", t("Guides", "मार्गदर्शन")],
        ["rera", t("Check RERA", "रेरा जाँचें")],
        ["trust", t("Trust report", "भरोसा रिपोर्ट")],
        ["legal/ranking", t("How results are ordered", "नतीजों का क्रम")],
      ],
    },
    {
      name: t("Help and rules", "मदद और नियम"),
      links: [
        ["help", t("Help", "मदद")],
        ["report", t("Report a problem", "शिकायत करें")],
        ["feedback", t("Tell us what you think", "अपनी राय दें")],
        ["legal/terms", t("Terms", "शर्तें")],
        ["legal/privacy", t("Privacy", "निजता")],
        ["legal/fair", t("Fair design", "निष्पक्ष डिज़ाइन")],
        ["legal/grievance", t("Complaints policy", "शिकायत नीति")],
      ],
    },
  ];
  return (
    <footer className={styles.footer}>
      <div className={styles.inside}>
        {groups.map(({ name, links }) => (
          <nav key={name} aria-label={name}>
            <h2>{name}</h2>
            <ul>
              {links.map(([href, text]) => (
                <li key={href}>
                  <a href={`/${lang}/${href}`}>{text}</a>
                </li>
              ))}
            </ul>
          </nav>
        ))}
        <div className={styles.close}>
          <p>
            <strong>{SITE_NAME}</strong> {copy.footer.about}
          </p>
          <ul className={styles.urgent}>
            {copy.footer.emergency.map((when, index) => (
              <li key={when}>
                {when} <a href={`tel:${EMERGENCY[index]}`}>{EMERGENCY[index]}</a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </footer>
  );
}
