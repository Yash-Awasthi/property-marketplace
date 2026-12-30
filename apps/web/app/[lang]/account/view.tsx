import type { ReactNode } from "react";
import ui from "@/components/ui.module.css";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import { TABS } from "./tabs";

export interface Offered {
  features: { platformFee: boolean; advertising: boolean; listingFee?: string | null } | null;
  experts: { states: string[] } | null;
}

interface Props extends Offered {
  lang: Language;
  /** The tab that is open. */
  name: string;
  section?: ReactNode;
}

export function AccountView({ lang, name, features, experts, section }: Props) {
  const t = pick(lang);
  const paid = features?.platformFee || features?.advertising || features?.listingFee;
  const shown = (key: string) => {
    const { within } = TABS[key]!;
    if (key === name) return true;
    if (key === "payments") return paid;
    if (key === "places") return Boolean(features?.listingFee);
    if (key === "business") return features?.advertising;
    return !within && (key !== "experts" || experts?.states.length);
  };
  return (
    <>
      <nav className={ui.tabs} aria-label={t("My account", "मेरा खाता")}>
        {Object.entries(TABS)
          .filter(([key]) => shown(key))
          .map(([key, item]) => (
            <a key={key} href={`/${lang}/account${key && `/${key}`}`} aria-current={key === name ? "page" : undefined}>
              {t(...item.name)}
            </a>
          ))}
      </nav>
      {section}
    </>
  );
}
