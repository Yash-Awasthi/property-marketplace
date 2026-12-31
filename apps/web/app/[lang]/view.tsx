import type { ReactNode } from "react";
import { Budget } from "@/components/budget";
import { Footer } from "@/components/chrome";
import { HomeSections } from "@/components/home-sections";
import { Icon, typeIcon } from "@/components/icon";
import type { IconName } from "@/components/icon-names";
import type { Adverts } from "@/components/local-adverts";
import ui from "@/components/ui.module.css";
import { COPY } from "@/lib/copy";
import type { About } from "@/lib/page-data";
import type { Language } from "@/lib/site";
import { pick, typeChoices } from "@/lib/text";
import type { HomeReply } from "@/lib/types";
import styles from "./page.module.css";

export const about = (lang: Language): About => ({ lang, path: "" });

const CHECK_ICONS: IconName[] = ["identification-card", "file-text", "map-pin", "crane", "calendar-check"];
const photo = (name: string) =>
  [800, 1280, 1600, 2400].map((width) => `/photos/${name}-${width}.avif ${width}w`).join(", ");

export function HomeView({
  lang,
  home,
  header,
  map,
  recent,
  advert,
  adverts,
  popup,
}: {
  lang: Language;
  home: HomeReply | null;
  header?: ReactNode;
  map?: ReactNode;
  recent?: ReactNode;
  advert?: ReactNode;
  adverts?: Adverts | null;
  popup?: ReactNode;
}) {
  const copy = COPY[lang];
  const { search } = copy;
  const t = pick(lang);

  return (
    <>
      <div className={styles.hero}>
        <img
          className={styles.photo}
          src="/photos/dusk-1600.avif"
          srcSet={photo("dusk")}
          sizes="100vw"
          width="2400"
          height="1600"
          alt=""
          fetchPriority="high"
        />
        <div data-over-photo="">{header}</div>
        <section className={styles.intro} aria-labelledby="first">
          <div>
            <h1 id="first">
              {copy.hero.heading.map((line) => (
                <span key={line}>{line} </span>
              ))}
            </h1>
            <p className={styles.lead}>{copy.hero.body}</p>
          </div>
          <search aria-label={search.label}>
            <form className={styles.search} action={`/${lang}/search`}>
              <fieldset className={styles.intent}>
                <legend className={styles.hidden}>{search.intent}</legend>
                <label>
                  <input type="radio" name="intent" value="buy" defaultChecked />
                  <span>{search.buy}</span>
                </label>
                <label>
                  <input type="radio" name="intent" value="rent" />
                  <span>{search.rent}</span>
                </label>
              </fieldset>
              <label className={styles.field} data-cell="">
                <span>{search.type}</span>
                <select name="type" defaultValue="any" data-columns="">
                  {[["any", search.anyType] as const, ...typeChoices(lang)].map(([value, label]) => (
                    <option key={value} value={value} data-icon={value === "any" ? "list" : typeIcon(value)}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <div className={styles.field} data-suggest="">
                <label htmlFor="home-place">{search.place}</label>
                <input
                  id="home-place"
                  name="place"
                  type="search"
                  placeholder={search.example}
                  autoComplete="off"
                  enterKeyHint="search"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={80}
                />
              </div>
              <button type="submit" className={ui.button}>
                <Icon name="magnifying-glass" />
                {search.submit}
              </button>
            </form>
            <ul className={styles.quick}>
              <li>
                <a href="#budget">
                  <Icon name="currency-inr" />
                  {t("Search by what you can pay a month", "महीने की किस्त से खोजें")}
                </a>
              </li>
              <li>
                <a href={`/${lang}/places`}>
                  <Icon name="map-trifold" />
                  {t("Choose a place from a list", "सूची से जगह चुनें")}
                </a>
              </li>
            </ul>
          </search>
        </section>
      </div>
      <main id="content">
        <HomeSections lang={lang} home={home} recent={recent} budget={<Budget lang={lang} />} adverts={adverts} />

        <section className={`${styles.band} ${styles.dawn}`}>
          <div className={styles.grid}>
            <div>
              <h2>{copy.sellers.heading}</h2>
              <p>{copy.sellers.body}</p>
              <p className={styles.strong}>{copy.sellers.note}</p>
            </div>
            <div className={styles.wide}>
              <table className={styles.offers}>
                <caption>{copy.sellers.caption}</caption>
                <thead>
                  <tr>
                    {copy.sellers.columns.map((name) => (
                      <th key={name} scope="col">
                        {name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {copy.sellers.rows.map((row, index) => (
                    <tr key={row.price}>
                      <th scope="row">
                        <span className={styles.who}>
                          <Icon name={index ? "briefcase" : "house"} />
                          {row.who}
                        </span>
                      </th>
                      <td>
                        <span className={styles.proof}>
                          <Icon name="seal-fill" />
                          {row.proof}
                        </span>
                      </td>
                      <td>{row.price}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section className={`${styles.band} ${styles.checks}`}>
          <div className={styles.grid}>
            <div className={styles.wide}>
              <h2>{copy.checks.heading}</h2>
              <p>{copy.checks.body}</p>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                {copy.checks.columns.map((name) => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {copy.checks.rows.map((row, index) => (
                <tr key={row.name}>
                  <th scope="row">
                    <span>
                      <Icon name={CHECK_ICONS[index]!} />
                      {row.name}
                    </span>
                  </th>
                  <td data-label={copy.checks.columns[1]}>{row.looks}</td>
                  <td data-label={copy.checks.columns[2]}>{row.not}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className={`${styles.band} ${styles.pale} ${styles.land}`}>
          <div className={styles.grid}>
            <div className={styles.model}>{map}</div>
            <div>
              <h2>{copy.land.heading}</h2>
              <p>{copy.land.body}</p>
            </div>
            <dl>
              {copy.land.facts.map((fact) => (
                <div key={fact.name}>
                  <dt>{fact.name}</dt>
                  <dd>{fact.text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className={styles.band}>
          <div className={styles.grid}>
            <div>
              <h2>{copy.safety.heading}</h2>
              <p>{copy.safety.body}</p>
            </div>
            <figure className={`${styles.chat} ${styles.wide}`}>
              <figcaption>{copy.safety.chatLabel}</figcaption>
              <p className={styles.mine}>
                <span className={styles.hidden}>{copy.safety.you}: </span>
                {copy.safety.messages[0]}
              </p>
              <p className={styles.theirs}>
                <span>{copy.safety.seller}</span>
                {copy.safety.messages[1]}
              </p>
              <p className={styles.warning}>
                <Icon name="warning-fill" />
                <span>
                  <strong>{copy.safety.warning}</strong> {copy.safety.report}
                </span>
              </p>
            </figure>
          </div>
        </section>

        {advert}

        <section className={`${styles.band} ${styles.list}`}>
          <img
            src="/photos/door-1600.avif"
            srcSet={photo("door")}
            sizes="(max-width: 640px) 100vw, 62vw"
            width="2400"
            height="1601"
            alt=""
            loading="lazy"
          />
          <div className={styles.grid}>
            <div>
              <h2>{copy.list.heading}</h2>
              <p>{copy.list.body}</p>
              <a className={ui.button} href={`/${lang}/list`}>
                {copy.list.action}
                <Icon name="arrow-right" />
              </a>
            </div>
          </div>
        </section>
      </main>
      {popup}
      <Footer copy={copy} lang={lang} />
    </>
  );
}
