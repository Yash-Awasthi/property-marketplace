import Link from "next/link";
import { PropertyCard } from "@/components/property-card";
import { projectTitle } from "@/lib/copy";
import { money, month } from "@/lib/format";
import { propertyPath } from "@/lib/paths";
import { load } from "@/lib/server-api";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import type { Card, HomeReply } from "@/lib/types";
import styles from "./home-sections.module.css";

export async function HomeSections({ lang }: { lang: Language }) {
  const home = await load<HomeReply>("/home", lang).catch(() => null);
  if (!home) return null;
  const t = pick(lang);
  const place = (item: { nameEn: string; nameHi: string | null }) => (lang === "hi" && item.nameHi) || item.nameEn;

  const tiles = (items: (Card & { rent?: boolean })[], rent = false) => (
    <ul className={styles.tiles}>
      {items.map((item) => (
        <li key={`${item.id}-${item.rent}`}>
          <PropertyCard
            layout="tile"
            lang={lang}
            href={propertyPath(lang, item)}
            type={item.type}
            address={item.typedAddress}
            place={place(item)}
            areaSqft={item.areaSqft}
            bedrooms={item.bedrooms}
            prices={[{ low: item.low, high: item.high, rent: item.rent ?? rent }]}
            sellers={item.sellers}
            confirmed={item.confirmed}
            frozen={item.frozen}
            photo={item.photo}
            photos={item.photos}
            photoCount={item.photoCount}
          />
        </li>
      ))}
    </ul>
  );

  const tools = [
    { href: "tools#emi", name: t("Monthly loan payment (EMI)", "लोन की मासिक किस्त (EMI)") },
    { href: "tools#cost", name: t("Cost of buying", "खरीदने का कुल खर्च") },
    { href: "tools#area", name: t("Area converter", "क्षेत्रफल बदलें") },
    { href: "tools#value", name: t("Asking price estimate", "माँगी गई कीमत का अंदाज़ा") },
    { href: "prices", name: t("Prices by locality", "इलाके के हिसाब से कीमत") },
    { href: "rera", name: t("How to check a RERA number", "रेरा नंबर कैसे जाँचें") },
  ];

  return (
    <div className={styles.sections}>
      {home.recent.length > 0 && (
        <section className={styles.section}>
          <h2>{t("Recently listed for sale", "बिक्री के लिए हाल में जुड़े")}</h2>
          {tiles(home.recent.slice(0, 8))}
        </section>
      )}

      {home.rentals.length > 0 && (
        <section className={`${styles.section} ${styles.tinted}`}>
          <h2>{t("Homes for rent", "किराये के घर")}</h2>
          {tiles(home.rentals.slice(0, 4), true)}
        </section>
      )}

      {home.projects.length > 0 && (
        <section className={styles.section}>
          <h2>{t("New projects", "नए प्रोजेक्ट")}</h2>
          <ul className={styles.rows}>
            {home.projects.map((project) => (
              <li key={project.id}>
                <Link className={styles.project} href={propertyPath(lang, project)}>
                  {project.photo?.[0] && (
                    <img
                      src={project.photo[0].url}
                      srcSet={project.photo.map((variant) => `${variant.url} ${variant.width}w`).join(", ")}
                      sizes="200px"
                      width={project.photo[0].width}
                      height={project.photo[0].height}
                      alt=""
                      loading="lazy"
                    />
                  )}
                  <strong>
                    {projectTitle(project)}
                    {project.projectName && <span>{project.typedAddress}</span>}
                    <span>{t(`From ${money(project.low, lang)}`, `${money(project.low, lang)} से शुरू`)}</span>
                  </strong>
                  <dl>
                    {project.builder && (
                      <div>
                        <dt>{t("Builder", "बिल्डर")}</dt>
                        <dd>{project.builder.name}</dd>
                      </div>
                    )}
                    {project.reraNumber && (
                      <div>
                        <dt>{t("RERA number", "रेरा नंबर")}</dt>
                        <dd>{project.reraNumber}</dd>
                      </div>
                    )}
                    {project.readyBy && (
                      <div>
                        <dt>{t("Ready by", "तैयार होने की तारीख")}</dt>
                        <dd>{month(project.readyBy, lang)}</dd>
                      </div>
                    )}
                  </dl>
                </Link>
              </li>
            ))}
          </ul>
          <Link className={styles.more} href={`/${lang}/projects`}>
            {t("All projects", "सभी प्रोजेक्ट")}
          </Link>
        </section>
      )}

      {home.types.some((entry) => entry.count > 0) && (
        <section className={`${styles.section} ${styles.tinted}`}>
          <h2>{t("Browse by type", "प्रकार से खोजें")}</h2>
          <ul className={styles.types}>
            {home.types
              .filter((entry) => entry.count > 0)
              .map((entry) => (
                <li key={entry.type}>
                  <Link href={`/${lang}/search?intent=buy&type=${encodeURIComponent(entry.type)}`}>
                    <span>{typeName(lang, entry.type)}</span>
                    <span className={styles.soft}>{entry.count.toLocaleString("en-IN")}</span>
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      )}

      {home.localities.length > 0 && (
        <section className={styles.section}>
          <h2>{t("Popular localities", "लोकप्रिय इलाके")}</h2>
          <ul className={styles.localities}>
            {home.localities.map((locality) => (
              <li key={locality.id}>
                <Link href={`/${lang}/locality/${locality.id}`}>
                  <strong>{place(locality)}</strong>
                  <span className={styles.soft}>
                    {t(
                      `${locality.count} ${locality.count === 1 ? "property" : "properties"}`,
                      `${locality.count} संपत्ति`,
                    )}
                    {locality.low !== null &&
                      t(`, from ${money(locality.low, lang)}`, `, ${money(locality.low, lang)} से शुरू`)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {home.commercial.length > 0 && (
        <section className={`${styles.section} ${styles.tinted}`}>
          <h2>{t("Shops, offices and buildings", "दुकान, दफ़्तर और इमारतें")}</h2>
          {tiles(home.commercial)}
          <Link className={styles.more} href={`/${lang}/commercial`}>
            {t("All commercial property", "सभी व्यावसायिक संपत्ति")}
          </Link>
        </section>
      )}

      <section className={styles.section}>
        <h2>{t("Tools", "टूल")}</h2>
        <ul className={styles.tools}>
          {tools.map((tool) => (
            <li key={tool.href}>
              <Link href={`/${lang}/${tool.href}`}>{tool.name}</Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
