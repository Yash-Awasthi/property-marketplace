import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import styles from "./too-few.module.css";

/** Stands where a price would be, and is as large as it. */
export function TooFew({ lang, found, least }: { lang: Language; found?: number; least: number }) {
  const t = pick(lang);
  return (
    <span className={styles.few}>
      <b>{t("Too few properties", "संपत्तियाँ अभी")}</b>
      <b>{t("listed to show", "इतनी कम हैं कि")}</b>
      <b>{t("a price yet", "कीमत नहीं दिखती")}</b>
      <span>
        {found === undefined
          ? t(`${least} are needed`, `${least} चाहिए`)
          : t(`${found} of ${least} needed`, `${least} में से ${found}`)}
      </span>
    </span>
  );
}
