import type { ReactNode } from "react";
import { Footer } from "@/components/chrome";
import { HomeSections } from "@/components/home-sections";
import { COPY } from "@/lib/copy";
import type { About } from "@/lib/page-data";
import type { Language } from "@/lib/site";
import { typeChoices } from "@/lib/text";
import type { HomeReply } from "@/lib/types";
import styles from "./page.module.css";

export const about = (lang: Language): About => ({ lang, path: "" });

export function HomeView({
  lang,
  home,
  header,
  map,
  recent,
  advert,
}: {
  lang: Language;
  home: HomeReply | null;
  header?: ReactNode;
  map?: ReactNode;
  recent?: ReactNode;
  advert?: ReactNode;
}) {
  const copy = COPY[lang];
  const { search } = copy;

  return (
    <>
      <div className={styles.top}>{header}</div>
      <main id="content">
        <div className={styles.hero}>
          <div className={styles.intro}>
            <h1>
              {copy.hero.heading.map((line) => (
                <span key={line}>{line} </span>
              ))}
            </h1>
            <div className={styles.lead}>
              <p>{copy.hero.body}</p>
              <p>{copy.hero.place}</p>
            </div>
            <search className={styles.searchArea} aria-label={search.label}>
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
                <label className={styles.field}>
                  <span>{search.type}</span>
                  <select name="type" defaultValue="any">
                    {[["any", search.anyType] as const, ...typeChoices(lang)].map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={`${styles.field} ${styles.place}`}>
                  <span>{search.place}</span>
                  <input name="place" type="search" placeholder={search.example} autoComplete="off" maxLength={80} />
                </label>
                <button type="submit">{search.submit}</button>
              </form>
            </search>
          </div>
          {map}
        </div>

        <HomeSections lang={lang} home={home} />
        {recent}

        <section className={styles.sellers}>
          <div>
            <h2>{copy.sellers.heading}</h2>
            <p>{copy.sellers.body}</p>
            <p className={styles.strong}>{copy.sellers.note}</p>
          </div>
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
              {copy.sellers.rows.map((row) => (
                <tr key={row.price}>
                  <th scope="row">{row.who}</th>
                  <td>{row.proof}</td>
                  <td>{row.price}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className={styles.checks}>
          <div className={styles.inner}>
            <h2>{copy.checks.heading}</h2>
            <p>{copy.checks.body}</p>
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
                {copy.checks.rows.map((row) => (
                  <tr key={row.name}>
                    <th scope="row">{row.name}</th>
                    <td data-label={copy.checks.columns[1]}>{row.looks}</td>
                    <td data-label={copy.checks.columns[2]}>{row.not}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className={styles.safety}>
          <figure className={styles.chat}>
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
              <strong>{copy.safety.warning}</strong> {copy.safety.report}
            </p>
          </figure>
          <div>
            <h2>{copy.safety.heading}</h2>
            <p>{copy.safety.body}</p>
          </div>
        </section>

        <section className={styles.land}>
          <h2>{copy.land.heading}</h2>
          <p>{copy.land.body}</p>
          <dl>
            {copy.land.facts.map((fact) => (
              <div key={fact.name}>
                <dt>{fact.name}</dt>
                <dd>{fact.text}</dd>
              </div>
            ))}
          </dl>
        </section>

        {advert}

        <section className={styles.list}>
          <div className={styles.inner}>
            <h2>{copy.list.heading}</h2>
            <p>{copy.list.body}</p>
            <a href={`/${lang}/list`}>{copy.list.action}</a>
          </div>
        </section>
      </main>
      <Footer copy={copy} lang={lang} />
    </>
  );
}
