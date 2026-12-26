import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AdvertLine } from "@/components/advert";
import { Page } from "@/components/page";
import ui from "@/components/ui.module.css";
import { pageData } from "@/lib/page-data";
import { load } from "@/lib/server-api";
import { isLanguage } from "@/lib/site";
import { pick } from "@/lib/text";
import { Facets } from "./facets";
import { Count, Held, LastNote, MainFields, MoreFields, NoAnswer, Order, PlaceNotes, Results, Words } from "./fields";
import { FilterToggle, KeptLink, SaveSearch, SearchMap } from "./parts";
import { about, searchOf } from "./read";
import styles from "./search.module.css";

export async function generateMetadata({ params, searchParams }: PageProps<"/[lang]/search">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLanguage(lang)) return {};
  return pageData(about(await searchParams, lang));
}

export default async function Search({ params, searchParams }: PageProps<"/[lang]/search">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const t = pick(lang);
  const shown = await searchOf(await searchParams, lang, (path) => load(path, lang));
  if (typeof shown === "string") redirect(shown);
  const { chosen, faults, address, reply, filters, after, rent, center, summary, filterNames } = shown;
  const { unfielded, facets, chips, without, panelFault } = shown;

  return (
    <Page lang={lang} path="/search">
      <div className={styles.bar}>
        {/* Outside the panel, so that a small screen shows it without opening the filters. */}
        <Words shown={shown} />
        <FilterToggle label={t("Filters", "फ़िल्टर")} open={panelFault} />
        <form id="search-filters" className={styles.filters} action={`/${lang}/search`}>
          <MainFields shown={shown} />
          <Facets
            lang={lang}
            groups={facets.map((facet) => ({ ...facet, label: filterNames[facet.name]! }))}
            chosen={chosen}
            query={filters}
            open={["seller", "minArea", "maxArea", ...facets.map(({ name }) => name)].some(
              (key) => chosen[key] || faults[key],
            )}
          >
            <MoreFields shown={shown} />
          </Facets>
          <Held shown={shown} />
        </form>
      </div>

      <h1 className={styles.title}>{summary}</h1>
      {chips.length > 0 && (
        <ul className={styles.chips} aria-label={t("Active filters", "लगे हुए फ़िल्टर")}>
          {chips.map(({ key, label }) => (
            <li key={key}>
              <KeptLink href={without(key)}>
                <span className={ui.hidden}>{t("Remove filter", "फ़िल्टर हटाएँ")} </span>
                {label} <span aria-hidden="true">×</span>
              </KeptLink>
            </li>
          ))}
        </ul>
      )}

      {Object.keys(unfielded)
        .filter((key) => faults[key])
        .map((key) => (
          <div key={key} className={`${ui.note} ${ui.alarm}`} role="alert">
            <p>
              <strong>{unfielded[key]}:</strong> {faults[key]}
            </p>
            <KeptLink href={without(key)}>
              {t("Search without it", "इसके बिना खोजें")}
              <span className={ui.hidden}>: {unfielded[key]}</span>
            </KeptLink>
          </div>
        ))}

      <PlaceNotes shown={shown} />
      {reply === undefined && <NoAnswer shown={shown} />}

      {reply && (
        <>
          <div className={`${ui.row} ${ui.between} ${styles.count}`}>
            <Count shown={shown} />
            <div className={styles.sort}>
              <Order shown={shown} />
              <SaveSearch lang={lang} name={summary} filters={filters} saved={chosen.saved} />
            </div>
          </div>

          {reply.total === 0 && reply.relax && reply.relax.results > 0 && (
            <div className={ui.note}>
              <p>
                {t(
                  `Without “${filterNames[reply.relax.filter] ?? reply.relax.filter}” there would be ${reply.relax.results}.`,
                  `“${filterNames[reply.relax.filter] ?? reply.relax.filter}” के बिना ${reply.relax.results} संपत्ति मिल सकती है।`,
                )}
              </p>
              <KeptLink href={without(reply.relax.filter)}>{t("Remove that filter", "यह शर्त हटाएँ")}</KeptLink>
            </div>
          )}

          <div className={styles.split}>
            <div className={styles.side}>
              <SearchMap
                lang={lang}
                query={filters}
                view={chosen.view}
                at={chosen.at}
                center={center}
                here={address({ box: "", view: "", at: "" })}
                base={address({ box: "", shape: "", view: "", at: "" })}
              />
            </div>
            <div>
              {reply.advert && <AdvertLine lang={lang} advert={reply.advert} rent={rent} />}

              <Results shown={shown} />
              <nav className={`${ui.row} ${ui.between}`} aria-label={t("More results", "और नतीजे")}>
                {after > 0 ? (
                  <KeptLink href={address({ after: String(Math.max(0, after - 20)) })}>
                    {t("Previous page", "पिछला पेज")}
                  </KeptLink>
                ) : (
                  <span />
                )}
                {reply.next !== null && (
                  <KeptLink href={address({ after: String(reply.next) })}>{t("Next page", "अगला पेज")}</KeptLink>
                )}
              </nav>
              <LastNote shown={shown} />
            </div>
          </div>
        </>
      )}
    </Page>
  );
}
