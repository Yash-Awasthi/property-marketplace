import { Icon } from "@/components/icon";
import { JsonLd } from "@/components/json-ld";
import ui from "@/components/ui.module.css";
import { area, day, money } from "@/lib/format";
import { type About, pageUrl } from "@/lib/page-data";
import { districtName } from "@/lib/paths";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import styles from "../projects.module.css";
import { type Project, stageName } from "./shown";

export const placeOf = (project: Project, lang: Language) => (lang === "hi" && project.nameHi) || project.nameEn;

export function about(lang: Language, project: Project): About {
  const where = `${placeOf(project, lang)}, ${districtName(lang, project)}`;
  return {
    lang,
    path: `/projects/${project.id}`,
    title: `${project.name}, ${placeOf(project, lang)}`,
    description: pick(lang)(
      `${project.name}, a project in ${where}. Unit types, prices with their dates, building work and RERA registrations.`,
      `${project.name}, ${where} में एक प्रोजेक्ट। यूनिट के प्रकार, तारीख के साथ कीमतें, निर्माण कार्य और रेरा पंजीकरण।`,
    ),
    index: !project.demonstration,
    picture: { property: project.id },
  };
}

export function ProjectView({ project, lang }: { project: Project; lang: Language }) {
  const t = pick(lang);
  const property = `/${lang}/property/${project.id}`;
  const ask = <a href={`${property}#sellers`}>{t("Ask for the price", "कीमत पूछें")}</a>;
  const asOn = (on: string) => t(`as on ${day(on, lang)}`, `${day(on, lang)} की स्थिति`);
  const notGiven = t("not given", "नहीं बताया गया");
  const cheapest = project.unitTypes
    .filter((type) => type.pricePaise !== null)
    .sort((a, b) => a.pricePaise! - b.pricePaise!)[0];
  const { progress } = project;

  return (
    <div className={ui.parts}>
      {project.demonstration && (
        <p className={ui.note}>
          <strong>{t("Demonstration only. This project does not exist.", "केवल नमूना। यह प्रोजेक्ट असल में नहीं है।")}</strong>
        </p>
      )}
      <h1>{project.name}</h1>
      <p className={ui.lead}>
        {project.typedAddress}, <a href={`/${lang}/locality/${project.localityId}`}>{placeOf(project, lang)}</a>,{" "}
        {districtName(lang, project)}
      </p>
      <p style={{ marginTop: 22 }}>
        <a className={ui.button} href={property}>
          <Icon name="images" />
          {t("Photos, sellers and contact", "फ़ोटो, विक्रेता और संपर्क")}
        </a>
      </p>

      <dl className={`${ui.facts} ${ui.section}`}>
        <div>
          <dt>{t("Price from", "शुरुआती कीमत")}</dt>
          <dd>{cheapest ? `${money(cheapest.pricePaise!, lang)}, ${asOn(cheapest.priceOn!)}` : ask}</dd>
        </div>
        <div>
          <dt>{t("Builder", "बिल्डर")}</dt>
          <dd>
            {project.builder ? <a href={`/${lang}/seller/${project.builder.id}`}>{project.builder.name}</a> : notGiven}
          </dd>
        </div>
        <div>
          <dt>{t("RERA number", "रेरा नंबर")}</dt>
          <dd>{project.reraNumber ?? notGiven}</dd>
        </div>
        <div>
          <dt>{t("Total units", "कुल यूनिट")}</dt>
          <dd>{project.totalUnits ?? notGiven}</dd>
        </div>
        <div>
          <dt>{t("Ready date", "तैयार होने की तारीख")}</dt>
          <dd>{project.readyBy ? day(project.readyBy, lang) : notGiven}</dd>
        </div>
        <div>
          <dt>{t("Site area", "साइट का क्षेत्रफल")}</dt>
          <dd>{area(project.areaSqft, lang)}</dd>
        </div>
      </dl>

      <section className={ui.section} id="units" data-wide="">
        <h2>{t("Compare the unit types", "यूनिट के प्रकारों की तुलना")}</h2>
        {!project.unitTypes.length ? (
          <p>
            {t("The builder has not listed unit types.", "बिल्डर ने यूनिट के प्रकार नहीं बताए हैं।")} {ask}
          </p>
        ) : (
          <div className={ui.fit}>
            <table className={`${ui.table} ${styles.compare}`} data-stack="">
              <thead>
                <tr>
                  <th scope="col">{t("Type", "प्रकार")}</th>
                  <th scope="col">{t("Price", "कीमत")}</th>
                  <th scope="col">{t("Carpet area", "कार्पेट क्षेत्रफल")}</th>
                  <th scope="col">{t("Built-up area", "बिल्ट-अप क्षेत्रफल")}</th>
                  <th scope="col">{t("Bedrooms", "बेडरूम")}</th>
                  <th scope="col">{t("Left", "बाकी")}</th>
                  <th scope="col">{t("Plan", "प्लान")}</th>
                </tr>
              </thead>
              <tbody>
                {project.unitTypes.map((type) => (
                  <tr key={type.id}>
                    <th scope="row">{type.name}</th>
                    <td data-label={t("Price", "कीमत")}>
                      {type.pricePaise === null ? (
                        ask
                      ) : (
                        <div>
                          <strong>{money(type.pricePaise, lang)}</strong>
                          <div className={ui.help}>{asOn(type.priceOn!)}</div>
                        </div>
                      )}
                    </td>
                    <td data-label={t("Carpet area", "कार्पेट क्षेत्रफल")}>{area(type.carpetSqft, lang)}</td>
                    <td data-label={t("Built-up area", "बिल्ट-अप क्षेत्रफल")}>
                      {type.builtUpSqft === null ? notGiven : area(type.builtUpSqft, lang)}
                    </td>
                    <td data-label={t("Bedrooms", "बेडरूम")}>{type.bedrooms ?? notGiven}</td>
                    <td data-label={t("Left", "बाकी")}>
                      {type.unitsLeft === null ? (
                        notGiven
                      ) : (
                        <div>
                          {type.unitsTotal === null
                            ? type.unitsLeft
                            : t(`${type.unitsLeft} of ${type.unitsTotal}`, `${type.unitsTotal} में से ${type.unitsLeft}`)}
                          <div className={ui.help}>{asOn(type.leftOn!)}</div>
                        </div>
                      )}
                    </td>
                    <td data-label={t("Plan", "प्लान")}>
                      {type.plan?.length ? (
                        <a href={type.plan.at(-1)!.url} aria-label={t(`Plan of ${type.name}`, `${type.name} का प्लान`)}>
                          {t("See plan", "प्लान देखें")}
                        </a>
                      ) : (
                        notGiven
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={ui.section} id="progress">
        <h2>{t("Building work", "निर्माण कार्य")}</h2>
        {!progress ? (
          <p>{t("The builder has not reported progress.", "बिल्डर ने काम की प्रगति नहीं बताई है।")}</p>
        ) : (
          <>
            <p>
              <strong>{stageName(lang, progress.stage)}</strong>
              {progress.percent !== null && t(`, ${progress.percent}% done`, `, ${progress.percent}% पूरा`)},{" "}
              {asOn(progress.happenedOn)}
            </p>
            {progress.percent !== null && (
              <div className={`${ui.bar} ${styles.progress}`} aria-hidden="true">
                <span style={{ width: `${progress.percent}%` }} />
              </div>
            )}
            {progress.note && <p>{progress.note}</p>}
            {progress.photos.length > 0 && (
              <ul className={styles.list}>
                {progress.photos.map(({ id, variants }) => (
                  <li key={id}>
                    {variants[0] && (
                      <a href={variants.at(-1)!.url}>
                        <img
                          className={styles.photo}
                          src={variants[0].url}
                          width={variants[0].width}
                          height={variants[0].height}
                          alt={t(
                            `Building work on ${day(progress.happenedOn, lang)}`,
                            `${day(progress.happenedOn, lang)} का निर्माण कार्य`,
                          )}
                          loading="lazy"
                        />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section className={ui.section} id="registrations">
        <h2>{t("RERA registrations", "रेरा पंजीकरण")}</h2>
        {!project.registrations.length ? (
          <p>{t("No registrations are listed.", "कोई पंजीकरण नहीं बताया गया है।")}</p>
        ) : (
          <ul className={ui.items}>
            {project.registrations.map((row) => (
              <li key={row.number}>
                <strong>{row.number}</strong>
                {row.covers && <span>{row.covers}</span>}
                <span>
                  {!row.endsOn
                    ? t("End date not given", "अंतिम तारीख नहीं बताई गई")
                    : row.ended
                      ? t(`Ended on ${day(row.endsOn, lang)}`, `${day(row.endsOn, lang)} को समाप्त`)
                      : t(`Valid until ${day(row.endsOn, lang)}`, `${day(row.endsOn, lang)} तक मान्य`)}
                </span>
                <span>
                  {row.checked
                    ? t("Checked by our staff", "हमारे कर्मचारियों ने जाँचा है")
                    : t("Not checked by us", "हमने नहीं जाँचा है")}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p>
          <a href={`/${lang}/rera`}>{t("How to check a registration", "पंजीकरण कैसे जाँचें")}</a>
        </p>
      </section>

      {project.flats.length > 0 && (
        <section className={ui.section} id="flats">
          <h2>{t("Flats and shops listed here", "यहाँ सूचीबद्ध फ़्लैट और दुकानें")}</h2>
          <ul className={ui.items}>
            {project.flats.map((flat) => (
              <li key={`${flat.id}-${flat.intent}`}>
                <a href={`/${lang}/property/${flat.id}`}>
                  {typeName(lang, flat.type)}
                  {flat.bedrooms !== null && t(`, ${flat.bedrooms} bedrooms`, `, ${flat.bedrooms} बेडरूम`)}
                  {flat.tower && t(`, tower ${flat.tower}`, `, टावर ${flat.tower}`)}, {area(flat.areaSqft, lang)}
                </a>
                <span>
                  {money(flat.pricePaise, lang)}{" "}
                  {flat.intent === "sale" ? t("for sale", "बिक्री के लिए") : t("a month rent", "प्रति माह किराया")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!project.demonstration && (
        <JsonLd
          data={{
            "@type": "ApartmentComplex",
            name: project.name,
            url: pageUrl(lang, `/projects/${project.id}`),
            address: {
              "@type": "PostalAddress",
              streetAddress: project.typedAddress,
              addressLocality: placeOf(project, lang),
              addressCountry: "IN",
            },
          }}
        />
      )}
    </div>
  );
}
