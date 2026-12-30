import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";

/** The mark says what it means: deals that a buyer or a paper confirmed, and no promise about the listing. */
export function VerifiedSeller({ lang, deals }: { lang: Language; deals: number }) {
  const t = pick(lang);
  return (
    <details>
      <summary>{t("Verified seller", "सत्यापित विक्रेता")}</summary>
      <p>
        {t(
          `${deals} deals confirmed on this site by buyers or by registered papers. No report about a false listing was upheld since.`,
          `इस साइट पर ${deals} सौदों की पुष्टि खरीदारों या पंजीकृत कागज़ों से हुई। तब से झूठे प्रस्ताव की कोई शिकायत सही नहीं पाई गई।`,
        )}
      </p>
      <p>
        {t("It does not promise that a listing has no problems.", "यह वादा नहीं है कि किसी प्रस्ताव में कोई समस्या नहीं है।")}
      </p>
    </details>
  );
}
