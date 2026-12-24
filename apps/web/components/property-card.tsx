import { area, day, priceRange } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import type { Variant } from "@/lib/types";
import styles from "./property-card.module.css";

interface Props {
  lang: Language;
  href: string;
  type: string;
  address: string;
  place: string;
  areaSqft: number;
  bedrooms: number | null;
  prices: { low: number; high: number; rent: boolean }[];
  sellers: number;
  confirmed: string | null;
  frozen?: boolean;
  photo: Variant[] | null;
  first?: boolean;
  /** Only adverts have this. */
  mark?: string;
}

export function PropertyCard(props: Props) {
  const { lang, photo, sellers, prices } = props;
  const t = pick(lang);
  return (
    <article className={styles.card}>
      <a href={props.href}>
        {photo?.length ? (
          <img
            src={photo[0]!.url}
            srcSet={photo.map((variant) => `${variant.url} ${variant.width}w`).join(", ")}
            sizes="(max-width: 700px) 100vw, 300px"
            width={photo[0]!.width}
            height={photo[0]!.height}
            alt=""
            loading={props.first ? "eager" : "lazy"}
            fetchPriority={props.first ? "high" : "auto"}
          />
        ) : (
          <span className={styles.none}>{t("No photo", "फ़ोटो नहीं")}</span>
        )}
        <div className={styles.text}>
          {props.mark && <span className={styles.mark}>{props.mark}</span>}
          <h2>
            {typeName(lang, props.type)}
            {props.bedrooms ? t(`, ${props.bedrooms} bedrooms`, `, ${props.bedrooms} बेडरूम`) : ""}
            {", "}
            {props.place}
          </h2>
          {prices.map((price) => (
            <p key={String(price.rent)} className={styles.price}>
              {priceRange(price.low, price.high, lang, price.rent)}
            </p>
          ))}
          {!prices.length && <p className={styles.price}>{t("Not available now", "अभी उपलब्ध नहीं")}</p>}
          <p>{area(props.areaSqft, lang, props.type === "farmland")}</p>
          <p className={styles.address}>{props.address}</p>
          <p className={styles.small}>
            {t(`${sellers} ${sellers === 1 ? "seller" : "sellers"}`, `${sellers} विक्रेता`)}
            {props.confirmed &&
              t(
                `. Confirmed available ${day(props.confirmed, lang)}`,
                `। उपलब्धता की पुष्टि ${day(props.confirmed, lang)}`,
              )}
          </p>
          {props.frozen && (
            <p className={styles.frozen}>
              {t("New contact is paused while we check a question.", "एक सवाल की जाँच तक नया संपर्क रोका गया है।")}
            </p>
          )}
        </div>
      </a>
    </article>
  );
}
