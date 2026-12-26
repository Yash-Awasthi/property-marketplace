import { area, day, money, priceRange } from "@/lib/format";
import { homeName, propertyPath } from "@/lib/paths";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { Card, Variant } from "@/lib/types";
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
  /** One list of variants per photo, for the collage. */
  photos?: Variant[][];
  photoCount?: number;
  layout?: "row" | "tile";
  first?: boolean;
  /** Only adverts have this. */
  mark?: string;
}

/** What a card shows of a property from a list of the API. */
export const cardOf = (lang: Language, item: Card & { district?: string }, rent: boolean): Props => ({
  lang,
  href: propertyPath(lang, item),
  type: item.type,
  address: item.typedAddress,
  place: (lang === "hi" && item.nameHi) || item.nameEn,
  areaSqft: item.areaSqft,
  bedrooms: item.bedrooms,
  prices: [{ low: item.low, high: item.high, rent }],
  sellers: item.sellers,
  confirmed: item.confirmed,
  frozen: item.frozen,
  photo: item.photo,
  photos: item.photos,
  photoCount: item.photoCount,
});

export function PropertyCard(props: Props) {
  const { lang, sellers, prices, layout = "row" } = props;
  const t = pick(lang);
  // Tiles sit under a section heading, rows directly under the page heading.
  const Heading = layout === "tile" ? "h3" : "h2";
  const all = (props.photos?.length ? props.photos : props.photo ? [props.photo] : []).filter((set) => set.length);
  const shown = all.slice(0, layout === "tile" ? 1 : 3);
  const count = Math.max(props.photoCount ?? 0, all.length);
  const sale = prices.find((price) => !price.rent);
  // Whole rupees, held in paise like every other amount.
  const rate = (paise: number) => money(Math.round(paise / props.areaSqft / 100) * 100, lang);
  // A project has one starting price and the area of the whole site.
  const perSqft =
    sale && props.areaSqft > 0 && props.type !== "project"
      ? sale.low === sale.high
        ? rate(sale.low)
        : t(`${rate(sale.low)} to ${rate(sale.high)}`, `${rate(sale.low)} से ${rate(sale.high)}`)
      : null;
  const what = homeName(
    lang,
    props,
    props.place,
    prices.map((price) => (price.rent ? "rent" : "sale")),
  );
  return (
    <article className={`${styles.card} ${layout === "tile" ? styles.tile : styles.row}`}>
      <a href={props.href}>
        <div className={styles.media} data-count={shown.length}>
          {shown.map((set, index) => (
            <img
              key={set[0]!.url}
              src={set[0]!.url}
              srcSet={set.map((variant) => `${variant.url} ${variant.width}w`).join(", ")}
              sizes={
                layout === "tile"
                  ? "(max-width: 640px) 100vw, 380px"
                  : index
                    ? "(max-width: 640px) 50vw, 180px"
                    : "(max-width: 640px) 100vw, 360px"
              }
              width={set[0]!.width}
              height={set[0]!.height}
              // One description per card; the other collage pictures add nothing to it.
              alt={index ? "" : t(`Photo: ${what}`, `फ़ोटो: ${what}`)}
              loading={props.first && !index ? "eager" : "lazy"}
              fetchPriority={props.first && !index ? "high" : "auto"}
            />
          ))}
          {!shown.length && (
            <span className={styles.none}>
              <svg viewBox="0 0 64 48" width="64" height="48" aria-hidden="true">
                <path d="M4 44h56M12 44V22L32 7l20 15v22M26 44V30h12v14" />
              </svg>
              {t("No photo", "फ़ोटो नहीं")}
            </span>
          )}
          {count > 1 && <span className={styles.count}>{t(`${count} photos`, `${count} फ़ोटो`)}</span>}
        </div>
        <div className={styles.text}>
          {props.mark && <span className={styles.mark}>{props.mark}</span>}
          <div>
            {prices.map((price) => (
              <p key={String(price.rent)} className={styles.price}>
                {props.type === "project"
                  ? t(`From ${money(price.low, lang)}`, `${money(price.low, lang)} से शुरू`)
                  : priceRange(price.low, price.high, lang, price.rent)}
              </p>
            ))}
            {!prices.length && <p className={styles.price}>{t("Not available now", "अभी उपलब्ध नहीं")}</p>}
            {perSqft && <p className={styles.small}>{t(`${perSqft} per sq ft`, `${perSqft} प्रति वर्ग फुट`)}</p>}
          </div>
          <Heading>{what}</Heading>
          <p className={styles.area}>{area(props.areaSqft, lang, props.type === "farmland")}</p>
          <p className={styles.address}>{props.address}</p>
          <div className={styles.foot}>
            <span>{t(`${sellers} ${sellers === 1 ? "seller" : "sellers"}`, `${sellers} विक्रेता`)}</span>
            {props.confirmed && (
              <span>
                {t(
                  `Confirmed available ${day(props.confirmed, lang)}`,
                  `उपलब्धता की पुष्टि ${day(props.confirmed, lang)}`,
                )}
              </span>
            )}
          </div>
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
