import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { SellerBlocked } from "@/components/blocked";
import { Page } from "@/components/page";
import ui from "@/components/ui.module.css";
import { answerTime } from "@/lib/answer-time";
import { askedPrice, day, sizeOf } from "@/lib/format";
import { pageData } from "@/lib/page-data";
import { loadOrNull } from "@/lib/server-api";
import { isLanguage, type Language } from "@/lib/site";
import { checkLimit, checkName, pick, roleName, typeName } from "@/lib/text";

interface SellerPage {
  name: string;
  since: string;
  answerMinutes: number | null;
  offers: {
    id: string;
    propertyId: string;
    intent: string;
    pricePaise: number;
    sellerRole: string;
    type: string;
    typedAddress: string;
    areaSqft: number;
    checks: { kind: string }[];
  }[];
  checks: { kind: string; checkedAt: string; expiresAt: string | null }[];
  rating: { average: number | null; count: number };
  reviews: { id: string; rating: number; body: string; reply: string | null; createdAt: string; author: string }[];
}

/** The title and the page need the same answer, which is not kept between visits. */
const find = cache((id: string, lang: Language) => loadOrNull<SellerPage>(`/sellers/${encodeURIComponent(id)}`, lang));

/** Brokers and builders are offered to search engines. A private owner is not. */
export async function generateMetadata({ params }: PageProps<"/[lang]/seller/[id]">): Promise<Metadata> {
  const { lang, id } = await params;
  if (!isLanguage(lang)) return {};
  const seller = await find(id, lang);
  if (!seller) return { robots: { index: false } };
  return pageData({
    lang,
    path: `/seller/${id}`,
    title: seller.name,
    description: pick(lang)("Offers, checks and reviews of this seller.", "इस विक्रेता के प्रस्ताव, जाँच और समीक्षाएँ।"),
    index: seller.offers.some((offer) => offer.sellerRole === "broker" || offer.sellerRole === "builder"),
  });
}

export default async function Seller({ params }: PageProps<"/[lang]/seller/[id]">) {
  const { lang, id } = await params;
  if (!isLanguage(lang)) notFound();
  const seller = await find(id, lang);
  if (!seller) notFound();
  const t = pick(lang);
  const roles = [...new Set(seller.offers.map((offer) => offer.sellerRole))];
  return (
    <Page lang={lang} path={`/seller/${id}`}>
      <h1>{seller.name}</h1>
      <SellerBlocked lang={lang} sellerId={id} />
      <p className={ui.lead}>
        {roles.map((role) => roleName(lang, role)).join(", ")}. {t("Member since", "सदस्य")} {day(seller.since, lang)}
      </p>
      {typeof seller.answerMinutes === "number" && <p>{answerTime(seller.answerMinutes, lang)}</p>}

      <section className={ui.section}>
        <h2>{t("Checks of this person", "इस व्यक्ति की जाँचें")}</h2>
        {seller.checks.length ? (
          <ul className={ui.items}>
            {seller.checks.map((check) => (
              <li key={check.kind}>
                <strong>{checkName(lang, check.kind)}</strong>
                <p>
                  {day(check.checkedAt, lang)}
                  {check.expiresAt && `, ${t("valid until", "मान्य तब तक")} ${day(check.expiresAt, lang)}`}.{" "}
                  {checkLimit(lang, check.kind)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p>{t("No check is valid at the moment.", "अभी कोई जाँच मान्य नहीं है।")}</p>
        )}
      </section>

      <section className={ui.section}>
        <h2>{t("Public offers", "सार्वजनिक प्रस्ताव")}</h2>
        <ul className={ui.items}>
          {seller.offers.map((offer) => (
            <li key={offer.id}>
              <a href={`/${lang}/property/${offer.propertyId}`}>
                <strong>
                  {askedPrice(offer.type, offer.pricePaise, offer.pricePaise, lang, offer.intent === "rent")}
                </strong>
                , {typeName(lang, offer.type)}, {sizeOf(offer, lang)}
              </a>
              <p className={ui.help}>{offer.typedAddress}</p>
              <p className={ui.help}>
                {roleName(lang, offer.sellerRole)}. {t("Checked for this offer:", "इस प्रस्ताव के लिए जाँच:")}{" "}
                {offer.checks.map((check) => checkName(lang, check.kind)).join(", ") || t("nothing yet", "अभी कुछ नहीं")}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section className={ui.section}>
        <h2>{t("Reviews after confirmed visits", "पक्की विज़िट के बाद की समीक्षाएँ")}</h2>
        {seller.rating.count > 0 && (
          <p>
            {t(
              `Rated ${seller.rating.average} of 5 by ${seller.rating.count}`,
              `${seller.rating.count} लोगों की रेटिंग 5 में से ${seller.rating.average}`,
            )}
          </p>
        )}
        {seller.reviews.length ? (
          <ul className={ui.items}>
            {seller.reviews.map((review) => (
              <li key={review.id}>
                <p>
                  <strong>{t(`${review.rating} of 5`, `5 में से ${review.rating}`)}</strong>, {review.author},{" "}
                  {day(review.createdAt, lang)}
                </p>
                <p>{review.body}</p>
                {review.reply && (
                  <p className={ui.note}>
                    {t("Reply:", "जवाब:")} {review.reply}
                  </p>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p>
            {t(
              "No reviews yet. Only people who completed a visit can write one.",
              "अभी कोई समीक्षा नहीं। केवल विज़िट पूरी करने वाले लोग लिख सकते हैं।",
            )}
          </p>
        )}
      </section>
      <p className={ui.section}>
        <a href={`/${lang}/report?type=account&id=${id}`}>{t("Report this person", "इस व्यक्ति की शिकायत करें")}</a>
      </p>
    </Page>
  );
}
