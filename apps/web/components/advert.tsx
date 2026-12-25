"use client";

import { useEffect, useRef } from "react";
import { api } from "@/lib/api";
import { priceRange } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { Advert } from "@/lib/types";
import styles from "./advert.module.css";

/** Marked as an advert, with who pays and why it is here. It counts after half of it was in view for a second. */
export function AdvertLine({ lang, advert, rent }: { lang: Language; advert: Advert; rent: boolean }) {
  const t = pick(lang);
  const line = useRef<HTMLElement>(null);
  const { id, token } = advert;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const watch = new IntersectionObserver(
      ([entry]) => {
        clearTimeout(timer);
        if (!entry?.isIntersecting) return;
        timer = setTimeout(() => {
          if (document.visibilityState !== "visible") return;
          watch.disconnect();
          api(`/adverts/${id}/seen`, { method: "POST", body: { token } }).catch(() => {});
        }, 1000);
      },
      { threshold: 0.5 },
    );
    watch.observe(line.current!);
    return () => {
      clearTimeout(timer);
      watch.disconnect();
    };
  }, [id, token]);
  return (
    <aside ref={line} className={styles.advert} aria-label={t("Advert", "विज्ञापन")}>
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
