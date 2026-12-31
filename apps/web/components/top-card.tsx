import styles from "@/app/[lang]/search/search.module.css";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { SearchReply } from "@/lib/types";
import { cardOf, PropertyCard } from "./property-card";

interface Props {
  lang: Language;
  item: SearchReply["top"][number];
  rent: boolean;
  layout?: "row" | "tile";
  first?: boolean;
}

/** Paid for or picked, always labelled. */
export function TopCard({ lang, item, rent, layout, first }: Props) {
  const t = pick(lang);
  const paid = item.label === "sponsored";
  return (
    <div>
      <PropertyCard
        {...cardOf(lang, item, rent)}
        layout={layout}
        first={first}
        mark={paid ? t("Sponsored", "प्रायोजित") : t("Suggested", "सुझाया गया")}
      />
      <p className={styles.note}>
        {paid
          ? t(`${item.seller} pays to stand here.`, `यहाँ दिखने के पैसे ${item.seller} देते हैं।`)
          : t("Picked by our staff, not paid for.", "हमारे कर्मचारियों ने चुना है, इसके पैसे नहीं लिए गए।")}{" "}
        <a href={`/${lang}/legal/ranking`}>{t("How this works", "यह कैसे काम करता है")}</a>
      </p>
    </div>
  );
}
