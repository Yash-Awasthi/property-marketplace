import type { ReactNode } from "react";
import { Icon, typeIcon } from "@/components/icon";
import { cardOf, PropertyCard } from "@/components/property-card";
import ui from "@/components/ui.module.css";
import { COPY } from "@/lib/copy";
import { askedPrice } from "@/lib/format";
import { pick, ROLES, roleName, typeChoices } from "@/lib/text";
import { inTown, type Shown } from "./read";
import styles from "./search.module.css";

// The parts of the search page that need no script.

interface Props {
  shown: Shown;
}

function Filter({
  name,
  label,
  fault,
  wide,
  children,
}: {
  name: string;
  label: string;
  fault: string | undefined;
  wide?: boolean;
  children: (props: { id: string; name: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode;
}) {
  const id = `search-${name}`;
  const about = `${id}-fault`;
  return (
    <div className={wide ? styles.wide : styles.field}>
      <label htmlFor={id}>
        <span>{label}</span>
        {children({ id, name, ...(fault && { "aria-invalid": true, "aria-describedby": about }) })}
      </label>
      {fault && (
        <p id={about} className={ui.fault}>
          {fault}
        </p>
      )}
    </div>
  );
}

/** A value from the address that is not among the options stays chosen, so that it is not lost. */
const options = (list: [string, string][], current: string | undefined, icon?: (value: string) => string) =>
  (current && !list.some(([value]) => value === current) ? [...list, [current, current]] : list).map(
    ([value, name]) => (
      <option key={value} value={value} data-icon={icon?.(value!)}>
        {name}
      </option>
    ),
  );

export function Words({ shown: { lang, chosen, faults, cities, city, nearMe, askNearMe, rent } }: Props) {
  const t = pick(lang);
  const cityName = city ? (lang === "hi" && city.nameHi) || city.nameEn : "";
  return (
    <div className={ui.field}>
      <label htmlFor="search-q">{t("Search in words", "शब्दों में खोजें")}</label>
      <div className={styles.say}>
        <input
          name="city"
          form="search-filters"
          className={`${ui.input} ${styles.city}`}
          list="search-cities"
          aria-label={t("City", "शहर")}
          placeholder={t("Which city?", "कौन सा शहर?")}
          defaultValue={cityName}
          key={cityName}
          maxLength={80}
          {...(faults.city && { "aria-invalid": true, "aria-describedby": "search-city-fault" })}
        />
        <datalist id="search-cities">
          {cities.map((one) => (
            <option key={one.id}>{(lang === "hi" && one.nameHi) || one.nameEn}</option>
          ))}
        </datalist>
        <input
          id="search-q"
          name="q"
          type="search"
          enterKeyHint="search"
          autoCorrect="off"
          spellCheck={false}
          form="search-filters"
          className={ui.input}
          defaultValue={chosen.words}
          key={chosen.words}
          placeholder={t("2 bhk Shankar Nagar under 40 lakh", "शंकर नगर में 40 लाख तक 2 बीएचके")}
          maxLength={200}
          {...(faults.words && { "aria-invalid": true, "aria-describedby": "search-q-fault" })}
        />
        <button type="submit" form="search-filters" className={ui.button}>
          <Icon name="magnifying-glass" />
          {t("Find", "ढूँढें")}
        </button>
      </div>
      <div className={styles.under}>
        <a href={nearMe} data-near-me={askNearMe ? "now" : ""}>
          <Icon name="crosshair" />
          {t("Near me", "मेरे पास")}
        </a>
        <a href={`/${lang}/places${rent ? "?intent=rent" : ""}`}>
          <Icon name="list" />
          {t("Choose from a list", "सूची से चुनें")}
        </a>
        {!rent && (
          <a href={`/${lang}#budget`}>
            <Icon name="currency-inr" />
            {t("Start from a monthly payment", "मासिक किस्त से शुरू करें")}
          </a>
        )}
      </div>
      <p role="status" className={ui.fault} data-near-me-fault="" hidden>
        {t(
          "Your position was not given. Write a place below instead; the other filters stay.",
          "आपकी जगह नहीं मिली। नीचे कोई जगह लिखें; बाकी फ़िल्टर बने रहेंगे।",
        )}
      </p>
      {faults.city && (
        <p id="search-city-fault" className={ui.fault}>
          {faults.city}
        </p>
      )}
      {faults.words && (
        <p id="search-q-fault" className={ui.fault}>
          {faults.words}
        </p>
      )}
    </div>
  );
}

export function MainFields({ shown }: Props) {
  const { lang, chosen, faults, rent, placeName, places, unknownPlace, types, filterNames, text, elsewhere } = shown;
  const t = pick(lang);
  const { search } = COPY[lang];
  return (
    <>
      <Filter name="intent" label={search.intent} fault={faults.intent}>
        {(field) => (
          <select {...field} defaultValue={rent ? "rent" : "buy"}>
            <option value="buy">{search.buy}</option>
            <option value="rent">{search.rent}</option>
          </select>
        )}
      </Filter>
      <Filter
        name="place"
        label={search.place}
        wide
        fault={unknownPlace && !elsewhere ? t("We do not know this place", "यह जगह हमें नहीं मिली") : undefined}
      >
        {(field) => (
          <input
            {...field}
            type="search"
            enterKeyHint="search"
            autoCorrect="off"
            spellCheck={false}
            defaultValue={places[0]?.kind === "city" ? "" : placeName}
            placeholder={search.example}
            maxLength={200}
          />
        )}
      </Filter>
      <Filter name="type" label={search.type} fault={faults.type}>
        {(field) => (
          <select {...field} defaultValue={chosen.type ?? "any"}>
            {options(
              [
                ["any", search.anyType],
                ...typeChoices(lang),
                // Words may name two kinds, such as "flat or house".
                ...(chosen.type?.includes(",") ? [[chosen.type, types(chosen.type)]] : []),
              ] as [string, string][],
              chosen.type,
              (value) => (value === "any" || value.includes(",") ? "list" : typeIcon(value)),
            )}
          </select>
        )}
      </Filter>
      {(["minPrice", "maxPrice"] as const).map((key, index) => (
        <Filter key={key} name={key} label={filterNames[key]!} fault={faults[key]}>
          {(field) => (
            <input
              {...field}
              defaultValue={text(key)}
              placeholder={
                chosen.type === "pg"
                  ? index
                    ? "10,000"
                    : "4,000"
                  : index
                    ? rent
                      ? "25,000"
                      : t("60 lakh", "60 लाख")
                    : rent
                      ? "10,000"
                      : t("20 lakh", "20 लाख")
              }
            />
          )}
        </Filter>
      ))}
      {chosen.type !== "pg" && (
        <Filter name="bedrooms" label={filterNames.bedrooms!} fault={faults.bedrooms}>
          {(field) => (
            <select {...field} defaultValue={chosen.bedrooms ?? ""}>
              {options(
                [
                  ["", t("Any", "कोई भी")],
                  ...[1, 2, 3, 4, 5].map((count): [string, string] => [
                    String(count),
                    t(`${count} or more`, `${count} या अधिक`),
                  ]),
                ],
                chosen.bedrooms,
              )}
            </select>
          )}
        </Filter>
      )}
      <button type="submit" className={ui.button} data-live-count="">
        {search.submit}
      </button>
    </>
  );
}

export function MoreFields({ shown: { lang, chosen, faults, filterNames } }: Props) {
  const t = pick(lang);
  return (
    <>
      <Filter name="seller" label={filterNames.seller!} fault={faults.seller}>
        {(field) => (
          <select {...field} defaultValue={chosen.seller ?? ""}>
            {options(
              [
                ["", t("Anyone", "कोई भी")],
                ...Object.keys(ROLES).map((role): [string, string] => [role, roleName(lang, role)]),
              ],
              chosen.seller,
            )}
          </select>
        )}
      </Filter>
      {(["minArea", "maxArea"] as const).map((key) => (
        <Filter key={key} name={key} label={`${filterNames[key]} (${t("sq ft", "वर्ग फुट")})`} fault={faults[key]}>
          {(field) => <input {...field} inputMode="decimal" defaultValue={chosen[key]} />}
        </Filter>
      ))}
    </>
  );
}

/** What the address holds and no field shows, so that the form sends it along. */
export function Held({ shown: { chosen, reply, city } }: Props) {
  const free = !chosen.locality && (chosen.near || chosen.box || chosen.shape);
  // With results, the order and the map give theirs themselves.
  const held = [
    "locality",
    "around",
    "box",
    "shape",
    "near",
    "within",
    "from",
    "fromWords",
    "saved",
    ...(reply ? [] : ["sort", "view", "at"]),
  ].map((name) => chosen[name] && <input key={name} type="hidden" name={name} value={chosen[name]} />);
  return (
    <>
      {held}
      {free && <input type="hidden" name="cityWas" value={city?.id ?? ""} />}
    </>
  );
}

const inCity = (city: Shown["city"], lang: Shown["lang"]) => (city && lang === "hi" && city.nameHi) || city?.nameEn;

export function PlaceNotes({ shown }: Props) {
  const { lang, places, others, typed, several, unknownPlace, elsewhere, city, cities, address, chosen } = shown;
  const t = pick(lang);
  const links = others.map((other, index) => (
    <span key={other.id}>
      {index > 0 && ", "}
      <a href={address({ locality: other.id, words: "", around: "", city: "" })}>{inTown(other, lang)}</a>
    </span>
  ));
  return (
    <>
      {!city && !chosen.city && cities.length > 1 && !chosen.near && !chosen.box && !chosen.shape && (
        <p className={ui.note}>
          <span>
            {t("Which city?", "कौन सा शहर?")}{" "}
            {cities.slice(0, 8).map((one, index) => (
              <span key={one.id}>
                {index > 0 && ", "}
                <a href={address({ city: one.id })}>{(lang === "hi" && one.nameHi) || one.nameEn}</a>
              </span>
            ))}
          </span>
        </p>
      )}
      {elsewhere && others.length > 0 && (
        <p className={ui.note}>
          <span>
            {t(
              `We know no “${typed || several}” in ${inCity(city, lang)}. Did you mean`,
              `${inCity(city, lang)} में “${typed || several}” हमें नहीं मिला। क्या आपका मतलब था`,
            )}{" "}
            {links}?
          </span>
        </p>
      )}
      {!elsewhere && (places[0] || several) && others.length > 0 && (
        <p className={ui.note}>
          <span>
            {t("Did you mean", "क्या आपका मतलब था")} {links}?
          </span>
        </p>
      )}

      {unknownPlace && !elsewhere && (
        <div className={ui.note}>
          <p>
            <strong>{t(`We do not know a place called “${typed}”.`, `हमें “${typed}” नाम की जगह नहीं मिली।`)}</strong>
          </p>
          <p>
            {t(
              "Check the spelling, or leave the place empty to see everything.",
              "वर्तनी जाँचें, या सब देखने के लिए जगह खाली छोड़ें।",
            )}
          </p>
          <a href={address({})}>{t("Search everywhere", "हर जगह खोजें")}</a>
        </div>
      )}
    </>
  );
}

/** After a search by name, the way to a search by distance; after that, its radius and the way back. */
export function DistanceNote({ shown }: Props) {
  const { lang, chosen, mentions, byDistance, backToName } = shown;
  const t = pick(lang);
  if (byDistance) {
    return (
      <p className={ui.help}>
        {t(
          `Showing listings whose address mentions ${mentions}. Some nearby homes may not.`,
          `वे संपत्तियाँ दिख रही हैं जिनके पते में ${mentions} है। पास की कुछ छूट सकती हैं।`,
        )}{" "}
        <a href={byDistance}>{t("Search by distance instead", "दूरी से खोजें")}</a>
      </p>
    );
  }
  if (!chosen.near) return null;
  const within = chosen.within ?? "5";
  return (
    <form action={`/${lang}/search`} className={`${ui.row} ${styles.distance}`} data-distance="">
      {Object.entries(chosen).map(
        ([name, value]) => name !== "within" && <input key={name} type="hidden" name={name} value={value} />,
      )}
      <label htmlFor="search-within">
        {t("Within", "दायरा")} <output htmlFor="search-within">{within}</output> {t("km", "किमी")}
      </label>
      <input id="search-within" type="range" name="within" min="1" max="25" step="1" defaultValue={within} />
      <button type="submit" className={`${ui.button} ${ui.quiet}`}>
        {t("Show", "दिखाएँ")}
      </button>
      {backToName && <a href={backToName}>{t("Back to the search by name", "नाम से खोज पर वापस")}</a>}
    </form>
  );
}

export function NoAnswer({ shown: { lang, minutes, page, address } }: Props) {
  const t = pick(lang);
  return (
    <div className={`${ui.note} ${ui.alarm}`} role="alert">
      <p>
        <strong>
          {minutes
            ? t(
                `Too many searches from here. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
                `यहाँ से बहुत बार खोज हुई। ${minutes} मिनट बाद फिर कोशिश करें।`,
              )
            : t("The search is not answering just now.", "खोज अभी जवाब नहीं दे रही है।")}
        </strong>
      </p>
      <a href={address(page ? { after: page } : {})}>{t("Try again", "फिर कोशिश करें")}</a>
    </div>
  );
}

export function Count({ shown: { lang, reply } }: Props) {
  const t = pick(lang);
  if (!reply) return null;
  return (
    <p role="status">
      {reply.total === 0 ? (
        t("Nothing matches this search yet.", "अभी इस खोज से कुछ मेल नहीं खाता।")
      ) : (
        <strong>
          {t(
            `${reply.total}${reply.more ? "+" : ""} ${reply.total === 1 ? "property" : "properties"}`,
            `${reply.total}${reply.more ? "+" : ""} ${reply.total === 1 ? "संपत्ति" : "संपत्तियाँ"}`,
          )}
        </strong>
      )}{" "}
      <a href={`/${lang}/legal/ranking`}>{t("How the order works", "क्रम कैसे तय होता है")}</a>
    </p>
  );
}

export function Order({ shown: { lang, chosen, faults, sorts } }: Props) {
  const t = pick(lang);
  return (
    <>
      <Filter name="sort" label={t("Order", "क्रम")} fault={faults.sort}>
        {(field) => (
          <select {...field} form="search-filters" defaultValue={chosen.sort ?? "best"}>
            {options(sorts, chosen.sort)}
          </select>
        )}
      </Filter>
      <button type="submit" form="search-filters" className={`${ui.button} ${ui.quiet}`}>
        {t("Sort", "क्रम लगाएँ")}
      </button>
    </>
  );
}

/** Paid for or picked, always labelled. The order of everything below is the same without them. */
export function Top({ shown: { lang, reply, rent } }: Props) {
  const t = pick(lang);
  if (!reply?.top.length) return null;
  return (
    <section className={styles.results} aria-label={t("Sponsored and suggested", "प्रायोजित और सुझाए गए")}>
      {reply.top.map((item) => {
        const paid = item.label === "sponsored";
        return (
          <div key={item.id}>
            <PropertyCard
              {...cardOf(lang, item, rent)}
              mark={paid ? t("Sponsored", "प्रायोजित") : t("Suggested", "सुझाया गया")}
            />
            <p className={styles.note}>
              {paid
                ? t(`${item.seller} pays to stand here.`, `यहाँ दिखने के पैसे ${item.seller} देते हैं।`)
                : t("Picked by our staff, not paid for.", "हमारे कर्मचारियों ने चुना है, इसके पैसे नहीं लिए गए।")}{" "}
              <a href={`/${lang}/legal/ranking`}>{t("How this works", "यह कैसे काम करता है")}</a>
            </p>
          </div>
        );
      })}
    </section>
  );
}

export function Results({ shown: { lang, reply, rent } }: Props) {
  const t = pick(lang);
  return (
    <div className={styles.results}>
      {reply?.items.map((item, index) => (
        <div key={item.id}>
          <PropertyCard {...cardOf(lang, item, rent)} first={index === 0} />
          {(item.allSellers > item.sellers || item.allLow !== item.low || item.allHigh !== item.high) && (
            <p className={styles.note}>
              {t(
                `All ${item.allSellers} ${item.allSellers === 1 ? "seller" : "sellers"}: `,
                `सभी ${item.allSellers} विक्रेता: `,
              )}
              {askedPrice(item.type, item.allLow, item.allHigh, lang, rent)}
            </p>
          )}
          {!item.exactPlace && (
            <p className={styles.note}>{t("The map shows only the locality", "नक्शे पर सिर्फ़ इलाका दिखता है")}</p>
          )}
        </div>
      ))}
    </div>
  );
}

/** Kept apart from the results, because they are not what was asked for. */
export function Close({ shown: { lang, reply, rent } }: Props) {
  const t = pick(lang);
  if (!reply?.close.length) return null;
  return (
    <section>
      <h2>{t("Most of your words match these", "आपके ज़्यादातर शब्द इनसे मिलते हैं")}</h2>
      <div className={styles.results}>
        {reply.close.map((item) => (
          <PropertyCard key={item.id} {...cardOf(lang, item, rent)} />
        ))}
      </div>
    </section>
  );
}

export function LastNote({ shown: { lang, reply, chips, filterNames } }: Props) {
  const t = pick(lang);
  if (!reply || reply.next !== null || !reply.items.length || !(reply.more || chips.length)) return null;
  return (
    <p className={ui.note}>
      {!reply.more
        ? t(
            "That is everything that matches. To see more, remove a filter or choose a larger area.",
            "मेल खाने वाली सब संपत्तियाँ यही हैं। और देखने के लिए कोई शर्त हटाएँ या बड़ा इलाका चुनें।",
          )
        : reply.suggest
          ? t(
              `Only the first ${reply.most} are listed. To see the rest, set “${filterNames[reply.suggest]}”.`,
              `सिर्फ़ पहली ${reply.most} दिखाई जाती हैं। बाकी देखने के लिए “${filterNames[reply.suggest]}” चुनें।`,
            )
          : t(
              `Only the first ${reply.most} are listed. To see the rest, narrow the price or the map area.`,
              `सिर्फ़ पहली ${reply.most} दिखाई जाती हैं। बाकी देखने के लिए कीमत या नक्शे का हिस्सा छोटा करें।`,
            )}
    </p>
  );
}
