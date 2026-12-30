import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { businessKind } from "@/lib/text";
import styles from "./advert.module.css";
import { Icon } from "./icon";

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

export interface Adverts {
  /** The places an administrator opened. */
  places: { sides: boolean; banner: boolean; popup: boolean };
  items: LocalAdvert[];
}

const MOST = 5;

/**
 * Up to five adverts that take turns in one box, and the offer of the box itself while it is not full.
 * src/adverts.ts turns them, counts what was in view and opens what was clicked.
 */
function AdvertShow({
  lang,
  items,
  shape,
  start = 0,
}: {
  lang: Language;
  items: LocalAdvert[];
  shape: "side" | "banner" | "popup";
  /** Which one is first, so that two boxes on a page do not show the same. */
  start?: number;
}) {
  const t = pick(lang);
  const opens = {
    website: t("Visit website", "वेबसाइट देखें"),
    map: t("See on a map", "नक्शे पर देखें"),
    phone: t("Call them", "कॉल करें"),
    whatsapp: t("WhatsApp them", "WhatsApp करें"),
    page: t("More about them", "उनके बारे में"),
  };
  const shown = items.slice(0, MOST);
  const count = Math.min(MOST, shown.length + 1);
  const first = start % count;
  const slide = (index: number) => ({
    className: styles.slide,
    hidden: index !== first,
    "data-slide": "",
    role: "group",
    "aria-label": t(`${index + 1} of ${count}`, `${count} में से ${index + 1}`),
  });
  return (
    <section className={styles.show} data-show="" data-shape={shape} aria-label={t("Adverts", "विज्ञापन")}>
      {shown.map((item, index) => (
        <div key={item.id} {...slide(index)} data-advert={item.id} data-token={item.token}>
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
            item.picture && <img src={item.picture} alt="" width={320} height={240} loading="lazy" data-click="" />
          )}
          <div className={styles.words}>
            <small>
              {t("Advert", "विज्ञापन")}, {item.business}, {businessKind(lang, item.category)}
            </small>
            <strong>{item.headline}</strong>
            <p>{item.body}</p>
            <button type="button" data-click>
              {opens[item.opens]}
            </button>
          </div>
        </div>
      ))}
      {shown.length < MOST && (
        <div {...slide(shown.length)}>
          <a className={styles.free} href={`/${lang}/advertise`}>
            <small>{t("Advert space", "विज्ञापन की जगह")}</small>
            <strong>{t("Your ad can be here", "आपका विज्ञापन यहाँ हो सकता है")}</strong>
            <span>
              {t("See how it works", "जानें कैसे")}
              <Icon name="arrow-right" />
            </span>
          </a>
        </div>
      )}
      {count > 1 && (
        <div className={styles.keys}>
          {shape === "popup" && (
            <button type="button" data-turn="-1" aria-label={t("Previous advert", "पिछला विज्ञापन")}>
              <Icon name="caret-left" />
            </button>
          )}
          <button
            type="button"
            className={styles.hold}
            data-hold=""
            aria-pressed="false"
            aria-label={t("Stop the change of adverts", "विज्ञापनों का बदलना रोकें")}
          >
            {[...shown, null].slice(0, count).map((item, index) => (
              <i key={item?.id ?? "free"} data-dot="" data-now={index === first ? "" : undefined} />
            ))}
          </button>
          {shape === "popup" && (
            <button type="button" data-turn="1" aria-label={t("Next advert", "अगला विज्ञापन")}>
              <Icon name="caret-right" />
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** In the page, as wide as what stands around it. */
export function AdvertBanner({
  lang,
  adverts,
  first,
}: {
  lang: Language;
  adverts: Adverts | null | undefined;
  /** On the first page nobody asked for it, so it can be closed. */
  first?: boolean;
}) {
  const t = pick(lang);
  if (!adverts?.places.banner) return null;
  return (
    <aside className={`${styles.banner} ${first ? styles.home : ""}`} aria-label={t("Adverts", "विज्ञापन")}>
      <AdvertShow lang={lang} items={adverts.items} shape="banner" />
      {first && (
        <button type="button" className={styles.close} data-close-advert>
          {t("Close this advert", "यह विज्ञापन बंद करें")}
        </button>
      )}
    </aside>
  );
}

/**
 * One on the left and one on the right of each row of boxes, as high as the row. Without rows, two on each side that
 * begin beside the part with `data-beside` and stay in view until the end of the page. Only shown where the window has
 * room for them beside the text.
 */
export function AdvertSides({
  lang,
  adverts,
  rows,
  set = 0,
}: {
  lang: Language;
  adverts: Adverts | null | undefined;
  rows?: number;
  /** Counts the rows of one page that came before, so that each begins with other adverts. */
  set?: number;
}) {
  const t = pick(lang);
  if (!adverts?.places.sides) return null;
  const boxes = (index: number, count: number) =>
    Array.from({ length: count }, (_, row) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: a row is nothing but its place
      <AdvertShow key={row} lang={lang} items={adverts.items} shape="side" start={(set + row) * 2 + index} />
    ));
  return (["left", "right"] as const).map((side, index) => (
    <aside
      key={side}
      className={`${styles.side} ${rows ? "" : styles.top}`}
      data-side={side}
      aria-label={index ? t("Adverts on the right", "दाईं ओर विज्ञापन") : t("Adverts on the left", "बाईं ओर विज्ञापन")}
    >
      {rows ? boxes(index, rows) : <div>{boxes(index, 2)}</div>}
    </aside>
  ));
}

/** A window on the first page. src/home.ts opens it. */
export function AdvertPopup({ lang, adverts }: { lang: Language; adverts: Adverts | null | undefined }) {
  const t = pick(lang);
  if (!adverts?.places.popup) return null;
  return (
    <dialog className={styles.popup} data-popup="" tabIndex={-1} aria-label={t("Adverts", "विज्ञापन")}>
      <form method="dialog">
        <button type="submit" aria-label={t("Close", "बंद करें")}>
          <Icon name="x" />
        </button>
      </form>
      <AdvertShow lang={lang} items={adverts.items} shape="popup" />
    </dialog>
  );
}
