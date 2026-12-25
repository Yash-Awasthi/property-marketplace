import type { Language } from "./site";
import { pick } from "./text";

/** Said only of a seller who answers quickly, so it is rounded up to whole hours. */
export function answerTime(minutes: number, lang: Language): string {
  const t = pick(lang);
  const hours = Math.max(1, Math.ceil(minutes / 60));
  return hours === 1
    ? t("Usually answers within an hour", "आम तौर पर एक घंटे में जवाब देते हैं")
    : t(`Usually answers within ${hours} hours`, `आम तौर पर ${hours} घंटे में जवाब देते हैं`);
}
