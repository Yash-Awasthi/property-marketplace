import { area, day } from "./format";
import { pick } from "./pick";
import type { Language } from "./site";

/** A fact of a land record in words. Staff type their own names for facts, which are shown as typed. */
export function landFact(lang: Language, name: string, value: string): [string, string] {
  const t = pick(lang);
  if (name === "khasra") return [t("Khasra number", "खसरा नंबर"), value];
  if (name === "ulpin") return ["ULPIN", value];
  if (name === "areaSqft") return [t("Area", "क्षेत्रफल"), area(Number(value), lang, true)];
  if (name === "landUse") {
    const uses: Record<string, string> = {
      residential: t("Homes", "आवासीय"),
      commercial: t("Business", "व्यावसायिक"),
      industrial: t("Industry", "औद्योगिक"),
      agricultural: t("Farming", "कृषि"),
    };
    return [t("Land use", "भूमि उपयोग"), uses[value] ?? value];
  }
  return [name, value];
}

export const recordDates = (lang: Language, record: { fetchedAt: string; recordedOn?: string | null }) => {
  const t = pick(lang);
  const taken = `${t("taken on", "लिया गया")} ${day(record.fetchedAt, lang)}`;
  return record.recordedOn ? `${t("dated", "अभिलेख की तारीख")} ${day(record.recordedOn, lang)}, ${taken}` : taken;
};
