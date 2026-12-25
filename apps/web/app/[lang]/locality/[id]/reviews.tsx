import { JsonLd } from "@/components/json-ld";
import ui from "@/components/ui.module.css";
import { day } from "@/lib/format";
import { pageUrl } from "@/lib/page-data";
import { load } from "@/lib/server-api";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import { OwnReview } from "./own-review";
import { knownText, type Lived, livedText, RATED, type Ratings, ratingsText } from "./rated";

interface Reviews {
  count: number;
  leastForAverage: number;
  averages: Ratings;
  items: (Ratings & Lived & { id: string; author: string | null; body: string; createdAt: string })[];
}

export async function PlaceReviews({ lang, id, name }: { lang: Language; id: string; name: string }) {
  // Nothing of it is shown while the switch is off.
  const data = await load<Reviews>(`/localities/${id}/reviews`, lang).catch(() => null);
  if (!data) return null;
  const t = pick(lang);
  const averages = RATED.flatMap(([key, en, hi]) => {
    const value = data.averages[key];
    return value === null ? [] : [{ key, label: t(en, hi), value }];
  });
  return (
    <section className={ui.section}>
      <h2>{t("What residents say", "यहाँ रहने वाले क्या कहते हैं")}</h2>
      {averages.length > 0 ? (
        <>
          <JsonLd
            data={{
              "@context": "https://schema.org",
              "@type": "Place",
              name,
              url: pageUrl(lang, `/locality/${id}`),
              additionalProperty: averages.map(({ label, value }) => ({
                "@type": "PropertyValue",
                name: label,
                value,
                minValue: 1,
                maxValue: 5,
              })),
            }}
          />
          <ul className={ui.items}>
            {averages.map(({ key, label, value }) => (
              <li key={key}>
                <label className={ui.stack}>
                  <span>{t(`${label}: ${value} of 5`, `${label}: 5 में से ${value}`)}</span>
                  <meter min={0} max={5} value={value} style={{ width: "100%" }} />
                </label>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>
          {t(
            `Ratings appear once ${data.leastForAverage} reviews rate the same thing.`,
            `जब ${data.leastForAverage} समीक्षाएँ एक ही बात को अंक दें, तब अंक दिखेंगे।`,
          )}
        </p>
      )}
      {data.items.length ? (
        <ul className={ui.items}>
          {data.items.map((review) => (
            <li key={review.id}>
              <p>
                <strong>{review.author ?? t("A resident", "एक निवासी")}</strong>, {day(review.createdAt, lang)}
              </p>
              <p className={ui.help}>
                {livedText(lang, review)}. {knownText(lang, review.knownBy)}
              </p>
              {ratingsText(lang, review) && <p>{ratingsText(lang, review)}</p>}
              <p>{review.body}</p>
              <a href={`/${lang}/report?type=locality_review&id=${review.id}`}>
                {t("Report this review", "इस समीक्षा की शिकायत करें")}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p>{t("No reviews yet.", "अभी कोई समीक्षा नहीं।")}</p>
      )}
      <OwnReview lang={lang} id={id} />
    </section>
  );
}
