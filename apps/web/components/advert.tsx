import { priceRange } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { Advert } from "@/lib/types";
import styles from "./advert.module.css";

/** Marked as an advert, with who pays and why it is here. src/search.ts counts it once it was in view. */
export function AdvertLine({ lang, advert, rent }: { lang: Language; advert: Advert; rent: boolean }) {
  const t = pick(lang);
  return (
    <aside
      data-advert={advert.id}
      data-token={advert.token}
      className={styles.advert}
      aria-label={t("Advert", "विज्ञापन")}
    >
      <a href={`/${lang}/property/${advert.propertyId}`}>
        <strong>{t("Advert", "विज्ञापन")}</strong> {advert.typedAddress},{" "}
        {priceRange(advert.pricePaise, advert.pricePaise, lang, rent)}
      </a>
      <small>
        {t(`Paid by ${advert.advertiser}.`, `${advert.advertiser} ने इसके पैसे दिए हैं।`)}{" "}
        {advert.why === "place"
          ? t(
              "You see it because it is meant for the place you search in and fits your filters.",
              "यह इसलिए दिख रहा है कि यह आपकी खोज की जगह के लिए है और आपके फ़िल्टर से मेल खाता है।",
            )
          : t("You see it because it fits your filters.", "यह इसलिए दिख रहा है कि यह आपके फ़िल्टर से मेल खाता है।")}
      </small>
    </aside>
  );
}
