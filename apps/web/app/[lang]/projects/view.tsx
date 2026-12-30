import { Icon } from "@/components/icon";
import ui from "@/components/ui.module.css";
import { projectTitle } from "@/lib/copy";
import { day, money } from "@/lib/format";
import type { About } from "@/lib/page-data";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { ProjectCard } from "@/lib/types";
import styles from "./projects.module.css";

/** What the address asks for, and how the page writes such an address. */
export function askedOf(query: Record<string, string | string[] | undefined>, lang: Language) {
  const ready = query.ready === "now" || query.ready === "later" ? query.ready : undefined;
  // The server accepts an offset from 0 to 1000.
  const after = Math.min(1000, Math.max(0, Math.trunc(Number(query.after)) || 0));
  const href = (filter?: string, from = 0) => {
    const next = new URLSearchParams({ ...(filter && { ready: filter }), ...(from && { after: String(from) }) });
    return `/${lang}/projects${next.size ? `?${next}` : ""}`;
  };
  return { ready, after, href };
}
type Asked = ReturnType<typeof askedOf>;

export const about = (lang: Language, plain: boolean): About => ({
  lang,
  path: plain ? "/projects" : undefined,
  title: pick(lang)("New projects", "नए प्रोजेक्ट"),
  description: pick(lang)(
    "New projects with the builder, the RERA number, the ready date and the asking price.",
    "नए प्रोजेक्ट, बिल्डर, रेरा नंबर, तैयार होने की तारीख और माँगी गई कीमत के साथ।",
  ),
  index: plain,
});

export function ProjectsView({
  lang,
  asked: { ready, after, href },
  data,
}: {
  lang: Language;
  asked: Asked;
  data: { items: ProjectCard[]; more: boolean } | null;
}) {
  const t = pick(lang);
  const filters = [
    [undefined, t("All", "सभी")],
    ["now", t("Ready now", "अभी तैयार")],
    ["later", t("Being built", "निर्माणाधीन")],
  ] as const;
  return (
    <div className={ui.parts}>
      <h1>{t("New projects", "नए प्रोजेक्ट")}</h1>
      <p className={ui.lead}>
        {t("Check the RERA record before you pay.", "भुगतान से पहले रेरा रिकॉर्ड जाँचें।")}{" "}
        <a href={`/${lang}/rera`}>{t("How to check", "कैसे जाँचें")}</a>
      </p>
      <nav className={ui.tabs} aria-label={t("Filter projects", "प्रोजेक्ट छाँटें")}>
        {filters.map(([value, label]) => (
          <a key={label} href={href(value)} aria-current={ready === value ? "page" : undefined}>
            {label}
          </a>
        ))}
      </nav>
      <div>
        {!data ? (
          <p>
            {t("Projects could not be loaded. Try again shortly.", "प्रोजेक्ट लोड नहीं हो सके। थोड़ी देर में फिर कोशिश करें।")}
          </p>
        ) : !data.items.length ? (
          <p>
            {t("No projects to show here.", "यहाँ दिखाने के लिए कोई प्रोजेक्ट नहीं है।")}{" "}
            <a href={ready || after ? href() : `/${lang}/search?intent=buy`}>
              {ready || after
                ? t("See all projects", "सभी प्रोजेक्ट देखें")
                : t("Search properties for sale", "बिक्री की संपत्ति खोजें")}
            </a>
          </p>
        ) : (
          <ul className={styles.list} data-beside="">
            {data.items.map((item) => {
              const photo = item.photo?.[0];
              const link = `/${lang}/projects/${item.id}`;
              return (
                <li key={item.id} className={styles.item}>
                  {photo ? (
                    <img
                      className={styles.photo}
                      src={photo.url}
                      srcSet={item.photo?.map((v) => `${v.url} ${v.width}w`).join(", ")}
                      sizes="(max-width: 640px) 100vw, 380px"
                      width={photo.width}
                      height={photo.height}
                      alt=""
                      loading="lazy"
                    />
                  ) : (
                    <span className={styles.photo}>
                      <Icon name="crane" size={44} />
                      {t("No photo", "फ़ोटो नहीं")}
                    </span>
                  )}
                  <h2>
                    <a href={link}>{projectTitle(item)}</a>
                  </h2>
                  <p>{item.projectName ? item.typedAddress : (lang === "hi" && item.nameHi) || item.nameEn}</p>
                  <dl className={styles.facts}>
                    <dt>{t("Price from", "शुरुआती कीमत")}</dt>
                    <dd>{item.low ? money(item.low, lang) : t("not given", "नहीं दी गई")}</dd>
                    <dt>{t("Builder", "बिल्डर")}</dt>
                    <dd>
                      {item.builder ? (
                        <a href={`/${lang}/seller/${item.builder.id}`}>{item.builder.name}</a>
                      ) : (
                        t("not given", "नहीं दिया गया")
                      )}
                    </dd>
                    <dt>{t("RERA number", "रेरा नंबर")}</dt>
                    <dd>{item.reraNumber || t("not given", "नहीं दिया गया")}</dd>
                    <dt>{t("Total units", "कुल यूनिट")}</dt>
                    <dd>{item.totalUnits ?? t("not given", "नहीं दी गई")}</dd>
                    <dt>{t("Ready date", "तैयार होने की तारीख")}</dt>
                    <dd>{item.readyBy ? day(item.readyBy, lang) : t("not given", "नहीं दी गई")}</dd>
                  </dl>
                  <a className={ui.go} href={link}>
                    {t("View details", "विवरण देखें")}
                    <Icon name="arrow-right" />
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {data?.more && after + data.items.length <= 1000 && (
        <p className={ui.section}>
          <a href={href(ready, after + data.items.length)}>{t("Older", "पुराने")}</a>
        </p>
      )}
    </div>
  );
}
