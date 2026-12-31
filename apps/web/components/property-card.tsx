import { askedPrice, day, money, sizeOf, viewed } from "@/lib/format";
import { homeName, propertyPath } from "@/lib/paths";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { Card, Variant } from "@/lib/types";
import { Icon, typeIcon } from "./icon";
import styles from "./property-card.module.css";

interface Props {
  id?: string;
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
  views?: number;
  photo: Variant[] | null;
  /** One list of variants per photo. The first is shown. */
  photos?: Variant[][];
  photoCount?: number;
  layout?: "row" | "tile";
  first?: boolean;
  /** Sponsored or suggested. */
  mark?: string;
}

/** What a card shows of a property from a list of the API. */
export const cardOf = (lang: Language, item: Card & { district?: string }, rent: boolean): Props => ({
  id: item.id,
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
  views: item.views,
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
  const shown = all.slice(0, 1);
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
  const size = sizeOf(props, lang);
  const what = homeName(
    lang,
    props,
    props.place,
    prices.map((price) => (price.rent ? "rent" : "sale")),
  );
  return (
    <article
      className={`${styles.card} ${layout === "tile" ? styles.tile : styles.row}`}
      data-card={props.id}
      data-look={styles.look}
    >
      <a href={props.href}>
        <div className={styles.media} data-photo="">
          {shown.map((set) => (
            <img
              key={set[0]!.url}
              src={set[0]!.url}
              srcSet={set.map((variant) => `${variant.url} ${variant.width}w`).join(", ")}
              // Said smaller than it is on a phone: a middling screen on a weak network then takes the light file.
              sizes="(max-width: 640px) 44vw, 400px"
              width={set[0]!.width}
              height={set[0]!.height}
              alt={t(`Photo: ${what}`, `फ़ोटो: ${what}`)}
              loading={props.first ? "eager" : "lazy"}
              fetchPriority={props.first ? "high" : "auto"}
            />
          ))}
          {!shown.length && (
            <span className={styles.none}>
              <Icon name={typeIcon(props.type)} />
              {t("No photo", "फ़ोटो नहीं")}
            </span>
          )}
          {count > 1 && (
            <span className={styles.count}>
              <Icon name="images" />
              {t(`${count} photos`, `${count} फ़ोटो`)}
            </span>
          )}
          {props.mark && <span className={styles.mark}>{props.mark}</span>}
        </div>
        <div className={styles.text}>
          <div>
            {prices.map((price) => (
              <p key={String(price.rent)} className={styles.price} data-price="">
                {askedPrice(props.type, price.low, price.high, lang, price.rent)}
              </p>
            ))}
            {!prices.length && <p className={styles.price}>{t("Not available now", "अभी उपलब्ध नहीं")}</p>}
            {perSqft && <p className={styles.small}>{t(`${perSqft} per sq ft`, `${perSqft} प्रति वर्ग फुट`)}</p>}
          </div>
          <Heading>{what}</Heading>
          {!what.includes(size) && (
            <p className={styles.area} data-line="">
              {size}
            </p>
          )}
          <p className={styles.address} data-line="">
            {props.address}
          </p>
          <div className={styles.foot}>
            <span>
              <Icon name={sellers === 1 ? "user-circle" : "users"} />
              {t(`${sellers} ${sellers === 1 ? "seller" : "sellers"}`, `${sellers} विक्रेता`)}
            </span>
            {props.confirmed && (
              <span>
                <Icon name="calendar-check" />
                {t(
                  `Confirmed available ${day(props.confirmed, lang)}`,
                  `उपलब्धता की पुष्टि ${day(props.confirmed, lang)}`,
                )}
              </span>
            )}
            {!!props.views && (
              <span>
                <Icon name="eye" />
                {viewed(props.views, lang)}
              </span>
            )}
          </div>
          {props.frozen && (
            <p className={styles.frozen}>
              <Icon name="hourglass-medium" />
              {t("New contact is paused while we check a question.", "एक सवाल की जाँच तक नया संपर्क रोका गया है।")}
            </p>
          )}
        </div>
      </a>
    </article>
  );
}
