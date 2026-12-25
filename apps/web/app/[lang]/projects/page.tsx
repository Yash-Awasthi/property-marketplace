import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import ui from "@/components/ui.module.css";
import { projectTitle } from "@/lib/copy";
import { day, money } from "@/lib/format";
import { pageData } from "@/lib/page-data";
import { propertyPath } from "@/lib/paths";
import { load } from "@/lib/server-api";
import { isLanguage } from "@/lib/site";
import { pick } from "@/lib/text";
import type { ProjectCard } from "@/lib/types";
import styles from "./projects.module.css";

export async function generateMetadata({ params, searchParams }: PageProps<"/[lang]/projects">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLanguage(lang)) return {};
  const plain = !Object.keys(await searchParams).length;
  return pageData({
    lang,
    path: plain ? "/projects" : undefined,
    title: pick(lang)("New projects", "नए प्रोजेक्ट"),
    description: pick(lang)(
      "New projects with the builder, the RERA number, the ready date and the asking price.",
      "नए प्रोजेक्ट, बिल्डर, रेरा नंबर, तैयार होने की तारीख और माँगी गई कीमत के साथ।",
    ),
    index: plain,
  });
}

export default async function ProjectsPage({ params, searchParams }: PageProps<"/[lang]/projects">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const query = await searchParams;
  const ready = query.ready === "now" || query.ready === "later" ? query.ready : undefined;
  // The server accepts an offset from 0 to 1000.
  const after = Math.min(1000, Math.max(0, Math.trunc(Number(query.after)) || 0));
  const href = (filter?: string, from = 0) => {
    const next = new URLSearchParams({ ...(filter && { ready: filter }), ...(from && { after: String(from) }) });
    return `/${lang}/projects${next.size ? `?${next}` : ""}`;
  };
  const data = await load<{ items: ProjectCard[]; more: boolean }>(
    href(ready, after).slice(lang.length + 1),
    lang,
  ).catch(() => null);
  const t = pick(lang);
  const filters = [
    [undefined, t("All", "सभी")],
    ["now", t("Ready now", "अभी तैयार")],
    ["later", t("Being built", "निर्माणाधीन")],
  ] as const;
  return (
    <Page lang={lang} path="/projects">
      <h1>{t("New projects", "नए प्रोजेक्ट")}</h1>
      <p className={ui.lead}>
        {t("Check the RERA record before you pay.", "भुगतान से पहले रेरा रिकॉर्ड जाँचें।")}{" "}
        <a href={`/${lang}/rera`}>{t("How to check", "कैसे जाँचें")}</a>
      </p>
      <nav className={`${ui.row} ${ui.section}`} aria-label={t("Filter projects", "प्रोजेक्ट छाँटें")}>
        {filters.map(([value, label]) => (
          <a
            key={label}
            className={`${ui.button} ${ui.quiet} ${ready === value ? styles.current : ""}`}
            href={href(value)}
            aria-current={ready === value ? "page" : undefined}
          >
            {label}
          </a>
        ))}
      </nav>
      <div className={ui.section}>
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
          <ul className={styles.list}>
            {data.items.map((item) => {
              const photo = item.photo?.[0];
              const link = propertyPath(lang, item);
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
                    <span className={styles.photo}>{t("No photo", "फ़ोटो नहीं")}</span>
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
                  <a className={`${ui.button} ${ui.quiet}`} href={link}>
                    {t("View details", "विवरण देखें")}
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
    </Page>
  );
}
