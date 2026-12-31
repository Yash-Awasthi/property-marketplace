"use client";

import { Icon } from "@/components/icon";
import type { IconName } from "@/components/icon-names";
import { Nothing } from "@/components/nothing";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import account from "../account/account.module.css";
import styles from "./staff.module.css";

export interface PanelPage {
  key: string;
  label: string;
  waiting: number;
}
export interface PanelGroup {
  key: string;
  name: string;
  icon: IconName;
  pages: PanelPage[];
}

/** Which page stands in which part. One that is named nowhere stands in the last. */
const PARTS: [key: string, en: string, hi: string, icon: IconName, pages: string[]][] = [
  [
    "people",
    "Support",
    "सहायता",
    "users",
    ["complaints", "appeals", "care", "held-messages", "people", "data-requests", "feedback"],
  ],
  [
    "listings",
    "Listings",
    "लिस्टिंग",
    "house",
    ["listings", "texts", "offers", "pictures", "matches", "joined", "corrections", "land-record", "land-records"],
  ],
  [
    "checks",
    "Checks",
    "जाँच",
    "shield-check",
    [
      "verifications",
      "identity-samples",
      "registrations",
      "authority",
      "papers",
      "live-video",
      "site-visits",
      "disputed",
      "signals",
      "signal-review",
      "approvals",
    ],
  ],
  [
    "money",
    "Adverts and money",
    "विज्ञापन और पैसा",
    "megaphone",
    ["switches", "businesses", "campaigns", "top", "listing-fees", "fee-calls", "money", "numbers"],
  ],
  [
    "rules",
    "Rules and records",
    "नियम और लेखा",
    "gear",
    ["places", "place-reviews", "professionals", "rules", "orders", "incidents", "security-log", "audit"],
  ],
];

export function groupsOf(lang: Language, pages: PanelPage[]): PanelGroup[] {
  const placed = new Set(PARTS.flatMap(([, , , , keys]) => keys));
  const strays = pages.filter(({ key }) => !placed.has(key));
  return PARTS.map(([key, en, hi, icon, keys], at) => ({
    key,
    name: pick(lang)(en, hi),
    icon,
    pages: [
      ...keys.flatMap((one) => pages.find((page) => page.key === one) ?? []),
      ...(at === PARTS.length - 1 ? strays : []),
    ],
  })).filter(({ pages }) => pages.length > 0);
}

const sum = (pages: PanelPage[]) => pages.reduce((all, { waiting }) => all + waiting, 0);

/** The number that waits. The words are for a reader that cannot see where it stands. */
const Waits = ({ lang, count }: { lang: Language; count: number }) =>
  count > 0 && (
    <span className={styles.number} title={pick(lang)(`${count} waiting`, `${count} बाकी`)}>
      {count}
    </span>
  );

export function PanelMenu({ lang, groups, current }: { lang: Language; groups: PanelGroup[]; current: string }) {
  const t = pick(lang);
  const overview = t("Overview", "एक नज़र में");
  const pages = groups.flatMap((group) => group.pages);
  return (
    <nav className={styles.menu} aria-label={t("Work queues", "काम की सूची")}>
      <label className={account.all}>
        <input type="checkbox" />
        {t("All pages", "सभी पेज")}
      </label>
      <span className={styles.now} aria-hidden="true">
        {pages.find(({ key }) => key === current)?.label ?? overview}
      </span>
      <a href={`/${lang}/staff`} aria-current={current === "" ? "page" : undefined}>
        <Icon name="table" />
        {overview}
      </a>
      {groups.map((group) => (
        <details key={group.key} open={group.pages.some(({ key }) => key === current)}>
          <summary>
            <Icon name={group.icon} />
            {group.name}
            <Waits lang={lang} count={sum(group.pages)} />
          </summary>
          {group.pages.map(({ key, label, waiting }) => (
            <a key={key} href={`/${lang}/staff/${key}`} aria-current={key === current ? "page" : undefined}>
              {label}
              <Waits lang={lang} count={waiting} />
            </a>
          ))}
        </details>
      ))}
      <button type="button" className={account.leave} data-sign-out="">
        <Icon name="door" />
        {t("Sign out", "साइन आउट")}
      </button>
    </nav>
  );
}

/** What waits first, and below it the way to every page. */
export function Overview({ lang, groups }: { lang: Language; groups: PanelGroup[] }) {
  const t = pick(lang);
  const waiting = groups.flatMap(({ icon, pages }) =>
    pages.filter((page) => page.waiting > 0).map((page) => ({ ...page, icon })),
  );
  return (
    <>
      <div>
        <h2>{t("Waiting for you", "आपके लिए बाकी")}</h2>
        {waiting.length === 0 ? (
          <Nothing>
            <p>{t("Nothing is waiting. New work shows up here.", "कुछ बाकी नहीं है। नया काम यहाँ दिखेगा।")}</p>
          </Nothing>
        ) : (
          <ul className={styles.tiles}>
            {waiting.map(({ key, label, waiting: count, icon }) => (
              <li key={key}>
                <a href={`/${lang}/staff/${key}`}>
                  <Icon name={icon} size={24} />
                  <strong>{count}</strong>
                  <span>{label}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
      <section>
        <h2>{t("All pages", "सभी पेज")}</h2>
        <div className={styles.parts}>
          {groups.map(({ key, name, icon, pages }) => (
            <div key={key}>
              <h3>
                <Icon name={icon} />
                {name}
              </h3>
              <ul>
                {pages.map((page) => (
                  <li key={page.key}>
                    <a href={`/${lang}/staff/${page.key}`}>
                      {page.label}
                      <Waits lang={lang} count={page.waiting} />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
