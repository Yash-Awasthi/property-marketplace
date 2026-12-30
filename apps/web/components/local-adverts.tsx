import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { businessKind } from "@/lib/text";
import styles from "./advert.module.css";

export interface LocalAdvert {
  id: string;
  headline: string;
  body: string;
  picture: string | null;
  video?: { url: string; poster: string } | null;
  opens: "website" | "map" | "phone" | "whatsapp" | "page";
  business: string;
  category: string;
  token: string;
}

/** Businesses near this place. src/adverts.ts counts what was in view and opens what was clicked. */
export function LocalAdverts({
  lang,
  items,
  closable,
}: {
  lang: Language;
  items: LocalAdvert[] | undefined;
  /** On the first page, where nobody asked for it. */
  closable?: boolean;
}) {
  const t = pick(lang);
  if (!items?.length) return null;
  const opens = {
    website: t("Opens their website", "उनकी वेबसाइट खुलेगी"),
    map: t("Opens the map", "नक्शा खुलेगा"),
    phone: t("Call them", "उन्हें कॉल करें"),
    whatsapp: t("Write to them on WhatsApp", "उन्हें WhatsApp पर लिखें"),
    page: t("More about them", "उनके बारे में"),
  };
  return (
    <aside className={styles.local} aria-label={t("Adverts", "विज्ञापन")}>
      {items.map((item) => (
        <div key={item.id} className={styles.card} data-advert={item.id} data-token={item.token}>
          {item.video ? (
            // biome-ignore lint/a11y/useMediaCaption: a business sends no captions, and the text beside it says the same
            <video
              src={item.video.url}
              poster={item.video.poster}
              controls
              playsInline
              preload="none"
              width={320}
              height={180}
              aria-label={t(`Video of ${item.business}`, `${item.business} का वीडियो`)}
            />
          ) : (
            item.picture && <img src={item.picture} width={160} height={120} alt="" loading="lazy" />
          )}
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
      {closable && (
        <button type="button" data-close-advert>
          {t("Close this advert", "यह विज्ञापन बंद करें")}
        </button>
      )}
    </aside>
  );
}
