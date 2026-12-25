import { propertyPath } from "@/lib/paths";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { Card } from "@/lib/types";
import { PropertyCard } from "./property-card";
import styles from "./similar.module.css";
import ui from "./ui.module.css";

export interface SimilarReply {
  intent: "sale" | "rent";
  items: (Card & {
    why: { km: number; areaPercent: number; pricePercent: number | null; sameBedrooms: boolean };
  })[];
}

function reason(lang: Language, { why }: SimilarReply["items"][number]) {
  const t = pick(lang);
  const parts = [why.km === 0 ? t("same locality", "वही इलाका") : t(`${why.km} km away`, `${why.km} किमी दूर`)];
  if (why.sameBedrooms) parts.push(t("as many bedrooms", "उतने ही बेडरूम"));
  const size = Math.abs(why.areaPercent);
  parts.push(
    size <= 5
      ? t("about the same size", "लगभग उतना ही बड़ा")
      : why.areaPercent > 0
        ? t(`${size}% larger`, `${size}% बड़ा`)
        : t(`${size}% smaller`, `${size}% छोटा`),
  );
  if (why.pricePercent !== null) {
    const price = Math.abs(why.pricePercent);
    parts.push(
      price <= 2
        ? t("about the same price", "लगभग वही कीमत")
        : why.pricePercent > 0
          ? t(`${price}% dearer`, `${price}% महँगा`)
          : t(`${price}% cheaper`, `${price}% सस्ता`),
    );
  }
  return parts.join(", ");
}

export function Similar({ lang, data }: { lang: Language; data: SimilarReply | null }) {
  const t = pick(lang);
  if (!data?.items.length) return null;
  return (
    <section className={ui.section} id="similar">
      <h2>{t("Similar properties", "मिलती-जुलती संपत्तियाँ")}</h2>
      <p className={ui.help}>
        {t(
          "Chosen by place, type, size and price only. Nobody can pay to be here.",
          "केवल जगह, प्रकार, आकार और कीमत से चुनी गई। पैसे देकर कोई यहाँ नहीं आ सकता।",
        )}
      </p>
      <ul className={styles.list}>
        {data.items.map((item) => (
          <li key={item.id}>
            <PropertyCard
              layout="tile"
              lang={lang}
              href={propertyPath(lang, item)}
              type={item.type}
              address={item.typedAddress}
              place={(lang === "hi" && item.nameHi) || item.nameEn}
              areaSqft={item.areaSqft}
              bedrooms={item.bedrooms}
              prices={[{ low: item.low, high: item.high, rent: data.intent === "rent" }]}
              sellers={item.sellers}
              confirmed={item.confirmed}
              frozen={item.frozen}
              photo={item.photo}
              photos={item.photos}
              photoCount={item.photoCount}
            />
            <p className={ui.help}>{reason(lang, item)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
