import ui from "@/components/ui.module.css";
import type { About } from "@/lib/page-data";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";

interface Place {
  id: string;
  kind: "state" | "district" | "city" | "locality";
  nameEn: string;
  nameHi: string | null;
}
export interface Steps {
  /** From the state down to the chosen place. */
  above: Place[];
  items: (Place & { properties: number | null })[];
}

export const about = (lang: Language, plain: boolean): About => ({
  lang,
  path: "/places",
  title: pick(lang)("Choose a place", "जगह चुनें"),
  description: pick(lang)(
    "Find property step by step: state, district, then city, village or locality.",
    "कदम-दर-कदम संपत्ति खोजें: राज्य, ज़िला, फिर शहर, गाँव या इलाका।",
  ),
  index: plain,
});

export function PlacesView({ lang, steps, rent }: { lang: Language; steps: Steps | null; rent: boolean }) {
  const t = pick(lang);
  const name = (place: Place) => (lang === "hi" && place.nameHi) || place.nameEn;
  const down = (id?: string, intent = rent) =>
    `/${lang}/places?${new URLSearchParams({ ...(intent && { intent: "rent" }), ...(id && { in: id }) })}`;
  const found = (id: string) => `/${lang}/search?intent=${rent ? "rent" : "buy"}&locality=${id}`;
  const here = steps?.above.at(-1);
  return (
    <div className={ui.parts}>
      <h1>{here ? t(`Places in ${name(here)}`, `${name(here)} की जगहें`) : t("Choose a place", "जगह चुनें")}</h1>
      <nav className={ui.tabs} aria-label={t("Buy or rent", "खरीदना या किराया")}>
        <a href={down(here?.id, false)} aria-current={rent ? undefined : "page"}>
          {t("Buy", "खरीदें")}
        </a>
        <a href={down(here?.id, true)} aria-current={rent ? "page" : undefined}>
          {t("Rent", "किराए पर लें")}
        </a>
      </nav>
      {here && (
        <p>
          <a href={down()}>{t("All places", "सभी जगहें")}</a>
          {steps!.above.slice(0, -1).map((place) => (
            <span key={place.id}>
              {" / "}
              <a href={down(place.id)}>{name(place)}</a>
            </span>
          ))}
          {" / "}
          {name(here)}
        </p>
      )}
      {here && (
        <p>
          <a className={ui.button} href={found(here.id)}>
            {t(`Search all of ${name(here)}`, `पूरे ${name(here)} में खोजें`)}
          </a>
        </p>
      )}
      {!steps && <p className={ui.note}>{t("The places could not be loaded.", "जगहें नहीं खुल सकीं।")}</p>}
      {steps && steps.items.length === 0 && (
        <p>{t("We know no smaller places here.", "यहाँ कोई और छोटी जगह हमें नहीं पता।")}</p>
      )}
      <ul className={ui.links}>
        {steps?.items.map((place) => (
          <li key={place.id}>
            <a href={place.kind === "locality" ? found(place.id) : down(place.id)}>
              {name(place)}
              {place.properties !== null && (
                <span>
                  {" "}
                  {place.properties === 1
                    ? t("1 property", "1 संपत्ति")
                    : t(`${place.properties} properties`, `${place.properties} संपत्तियाँ`)}
                </span>
              )}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
