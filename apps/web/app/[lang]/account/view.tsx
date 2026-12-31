import type { ReactNode } from "react";
import { Icon } from "@/components/icon";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import styles from "./account.module.css";
import { TABS } from "./tabs";

export interface Offered {
  features: { advertising: boolean; listingFee?: string | null } | null;
  experts: { states: string[] } | null;
}

interface Props extends Offered {
  lang: Language;
  /** The tab that is open. */
  name: string;
  /** One entry of the tab is open. */
  id?: string;
  section?: ReactNode;
}

export function AccountView({ lang, name, id, features, experts, section }: Props) {
  const t = pick(lang);
  const paid = features?.advertising || features?.listingFee;
  const shown = (key: string) => {
    const { within } = TABS[key]!;
    if (key === name) return true;
    if (key === "payments") return paid;
    if (key === "places") return Boolean(features?.listingFee);
    if (key === "business") return features?.advertising;
    return !within && (key !== "experts" || experts?.states.length);
  };
  return (
    <div className={name === "messages" && id ? `${styles.account} ${styles.alone}` : styles.account}>
      <nav className={styles.tabs} data-tabs="" aria-label={t("My account", "मेरा खाता")}>
        <label className={styles.all}>
          <input type="checkbox" />
          {t("All pages", "सभी पेज")}
        </label>
        {Object.entries(TABS)
          .filter(([key]) => shown(key))
          .map(([key, item]) => (
            <a key={key} href={`/${lang}/account${key && `/${key}`}`} aria-current={key === name ? "page" : undefined}>
              <Icon name={item.icon} />
              {t(...item.name)}
            </a>
          ))}
        <button type="button" className={styles.leave} data-sign-out="">
          <Icon name="door" />
          {t("Sign out", "साइन आउट")}
        </button>
      </nav>
      <div className={styles.body}>{section}</div>
    </div>
  );
}
