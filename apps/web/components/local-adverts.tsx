import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { businessKind } from "@/lib/text";
import styles from "./advert.module.css";

export interface LocalAdvert {
  id: string;
  headline: string;
  body: string;
  picture: string | null;
  opens: "website" | "map" | "phone" | "page";
  business: string;
  category: string;
  token: string;
}

/** Businesses near this place. src/adverts.ts counts what was in view and opens what was clicked. */
export function LocalAdverts({ lang, items }: { lang: Language; items: LocalAdvert[] | undefined }) {
  const t = pick(lang);
  if (!items?.length) return null;
  const opens = {
    website: t("Opens their website", "उनकी वेबसाइट खुलेगी"),
    map: t("Opens the map", "नक्शा खुलेगा"),
    phone: t("Call them", "उन्हें कॉल करें"),
    page: t("More about them", "उनके बारे में"),
  };
  return (
    <aside className={styles.local} aria-label={t("Adverts", "विज्ञापन")}>
      {items.map((item) => (
        <div key={item.id} className={styles.card} data-advert={item.id} data-token={item.token}>
          {item.picture && <img src={item.picture} width={160} height={120} alt="" loading="lazy" />}
          <div>
            <small>
              {t("Advert", "विज्ञापन")}, {item.business}, {businessKind(lang, item.category)}
            </small>
            <p>
              <strong>{item.headline}</strong>
            </p>
            <p>{item.body}</p>
            <button type="button" data-click>
              {opens[item.opens]}
            </button>
          </div>
        </div>
      ))}
      <a href={`/${lang}/services`}>{t("All services for the home", "घर की सभी सेवाएँ")}</a>
    </aside>
  );
}
