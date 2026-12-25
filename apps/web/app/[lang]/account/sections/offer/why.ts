import type { Language } from "@/lib/site";
import { checkName, missingText, pick, reasonText, STAFF_REASONS, staffReason } from "@/lib/text";
import type { OwnOffer } from "@/lib/types";

/** The reply for one's own offer also carries these. */
export type SellerOffer = OwnOffer & {
  publishedAt: string | null;
  bedrooms: number | null;
  details: { identity?: { reraNumber?: string }; noReraReason?: string; area?: { value: number; unit: string } };
  boundaryGeojson: { coordinates: [number, number][][] } | null;
};

/** A stored reason as text. What a staff member typed is marked as theirs, since it has one language only. */
export function why(lang: Language, code: string): string {
  const t = pick(lang);
  const byStaff = (key: string) => Object.hasOwn(STAFF_REASONS, key);
  if (code.startsWith("staff:")) {
    const key = code.slice("staff:".length);
    return byStaff(key) ? staffReason(lang, key) : why(lang, key);
  }
  if (byStaff(code)) return staffReason(lang, code);
  if (code === "account_restricted") {
    return t("Your account is limited or is being deleted", "आपका खाता सीमित है या मिटाया जा रहा है");
  }
  if (code === "price") return t("A price or a required term is missing", "कीमत या कोई ज़रूरी शर्त बाकी है");
  if (code === "account deleted") return t("The account was deleted", "खाता मिटा दिया गया");
  for (const label of [reasonText, missingText, checkName]) {
    const text = label(lang, code);
    if (text !== code) return text;
  }
  return `${t("Note from our staff:", "हमारे कर्मचारी का नोट:")} ${code}`;
}
