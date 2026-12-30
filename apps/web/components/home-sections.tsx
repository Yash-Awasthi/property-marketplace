import type { ReactNode } from "react";
import { cardOf, PropertyCard } from "@/components/property-card";
import { projectTitle } from "@/lib/copy";
import { askedPrice, money, month } from "@/lib/format";
import { propertyPath } from "@/lib/paths";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import type { Card, HomeReply } from "@/lib/types";
import styles from "./home-sections.module.css";
import { Icon, typeIcon } from "./icon";
import type { IconName } from "./icon-names";

interface Props {
  lang: Language;
  home: HomeReply | null;
  recent?: ReactNode;
  budget?: ReactNode;
}

export function HomeSections({ lang, home, recent, budget }: Props) {
  const t = pick(lang);
  const place = (item: { nameEn: string; nameHi: string | null }) => (lang === "hi" && item.nameHi) || item.nameEn;

  const tiles = (items: (Card & { rent?: boolean })[], rent = false) => (
    <ul className={styles.tiles}>
      {items.map((item) => (
        <li key={`${item.id}-${item.rent}`}>
          <PropertyCard layout="tile" {...cardOf(lang, item, item.rent ?? rent)} />
        </li>
      ))}
    </ul>
  );
  const head = (name: string, href?: string, all?: string) => (
    <div className={styles.head}>
      <h2>{name}</h2>
      {href && (
        <a className={styles.more} href={`/${lang}/${href}`}>
          {all}
          <Icon name="arrow-right" />
        </a>
      )}
    </div>
  );

  const tools: { href: string; name: string; icon: IconName }[] = [
    { href: "tools#emi", name: t("Monthly loan payment (EMI)", "लोन की मासिक किस्त (EMI)"), icon: "calculator" },
    { href: "tools#cost", name: t("Cost of buying", "खरीदने का कुल खर्च"), icon: "receipt" },
    { href: "tools#area", name: t("Area converter", "क्षेत्रफल बदलें"), icon: "ruler" },
    { href: "tools#value", name: t("Asking price estimate", "माँगी गई कीमत का अंदाज़ा"), icon: "scales" },
    { href: "prices", name: t("Prices by locality", "इलाके के हिसाब से कीमत"), icon: "chart-line-up" },
    { href: "rera", name: t("How to check a RERA number", "रेरा नंबर कैसे जाँचें"), icon: "certificate" },
  ];
  const types = home?.types.filter((entry) => entry.count > 0) ?? [];

  return (
    <div className={styles.sections}>
      {types.length > 0 && (
        <section className={`${styles.section} ${styles.kinds}`} aria-label={t("Browse by type", "प्रकार से खोजें")}>
          <ul className={styles.types}>
            {types.map((entry) => (
              <li key={entry.type}>
                <a
                  href={`/${lang}/search?intent=${entry.type === "pg" ? "rent" : "buy"}&type=${encodeURIComponent(entry.type)}`}
                >
                  <Icon name={typeIcon(entry.type)} />
                  <span>{typeName(lang, entry.type)}</span>
                  <span className={styles.soft}>
                    {t(`${entry.count.toLocaleString("en-IN")} listed`, `${entry.count.toLocaleString("en-IN")} संपत्ति`)}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {recent}

      {home && home.recent.length > 0 && (
        <section className={styles.section}>
          {head(
            t("Recently listed for sale", "बिक्री के लिए हाल में जुड़े"),
            "search?intent=buy&sort=newest",
            t("All for sale", "बिक्री की सभी"),
          )}
          {tiles(home.recent.slice(0, 6))}
        </section>
      )}

      {budget}

      {home && home.rentals.length > 0 && (
        <section className={styles.section}>
          {head(t("Homes for rent", "किराये के घर"), "search?intent=rent", t("All for rent", "किराये की सभी"))}
          {tiles(home.rentals.slice(0, 3), true)}
        </section>
      )}

      {home && home.projects.length > 0 && (
        <section className={`${styles.section} ${styles.pale}`}>
          {head(t("New projects", "नए प्रोजेक्ट"), "projects", t("All projects", "सभी प्रोजेक्ट"))}
          <ul className={styles.tiles}>
            {home.projects.slice(0, 3).map((project) => (
              <li key={project.id}>
                <a className={styles.project} href={propertyPath(lang, project)}>
                  <span className={styles.shot}>
                    {project.photo?.[0] && (
                      <img
                        src={project.photo[0].url}
                        srcSet={project.photo.map((variant) => `${variant.url} ${variant.width}w`).join(", ")}
                        sizes="(max-width: 640px) 100vw, 400px"
                        width={project.photo[0].width}
                        height={project.photo[0].height}
                        alt=""
                        loading="lazy"
                      />
                    )}
                  </span>
                  <strong>
                    {projectTitle(project)}
                    {project.projectName && <span>{project.typedAddress}</span>}
                    <span className={styles.price}>{askedPrice(project.type, project.low, project.high, lang)}</span>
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
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {home && home.localities.length > 0 && (
        <section className={styles.section}>
          {head(t("Popular localities", "लोकप्रिय इलाके"), "prices", t("Prices by locality", "इलाके के हिसाब से कीमत"))}
          <ul className={styles.lines}>
            {home.localities.map((locality) => (
              <li key={locality.id}>
                <a href={`/${lang}/locality/${locality.id}`}>
                  <strong>{place(locality)}</strong>
                  <span className={styles.soft}>
                    {t(
                      `${locality.count} ${locality.count === 1 ? "property" : "properties"}`,
                      `${locality.count} संपत्ति`,
                    )}
                    {locality.low !== null &&
                      t(`, from ${money(locality.low, lang)}`, `, ${money(locality.low, lang)} से शुरू`)}
                  </span>
                  <Icon name="arrow-right" />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {home && home.commercial.length > 0 && (
        <section className={`${styles.section} ${styles.pale}`}>
          {head(
            t("Shops, offices and buildings", "दुकान, दफ़्तर और इमारतें"),
            "commercial",
            t("All commercial property", "सभी व्यावसायिक संपत्ति"),
          )}
          {tiles(home.commercial.slice(0, 3))}
        </section>
      )}

      <section className={styles.section}>
        {head(t("Tools", "टूल"))}
        <ul className={`${styles.lines} ${styles.tools}`}>
          {tools.map((tool) => (
            <li key={tool.href}>
              <a href={`/${lang}/${tool.href}`}>
                <Icon name={tool.icon} />
                {tool.name}
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
