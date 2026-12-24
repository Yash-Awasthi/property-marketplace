import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import ui from "@/components/ui.module.css";
import { area, day, priceRange } from "@/lib/format";
import { loadOrNull } from "@/lib/server-api";
import { isLanguage } from "@/lib/site";
import { checkLimit, checkName, pick, roleName, typeName } from "@/lib/text";

export const metadata: Metadata = { robots: { index: false } };

interface SellerPage {
  name: string;
  since: string;
  offers: {
    id: string;
    propertyId: string;
    intent: string;
    pricePaise: number;
    sellerRole: string;
    type: string;
    typedAddress: string;
    areaSqft: number;
  }[];
  checks: { kind: string; checkedAt: string; expiresAt: string | null }[];
  reviews: { id: string; rating: number; body: string; reply: string | null; createdAt: string; author: string }[];
}

export default async function Seller({ params }: PageProps<"/[lang]/seller/[id]">) {
  const { lang, id } = await params;
  if (!isLanguage(lang)) notFound();
  const seller = await loadOrNull<SellerPage>(`/sellers/${encodeURIComponent(id)}`, lang);
  if (!seller) notFound();
  const t = pick(lang);
  return (
    <Page lang={lang} path={`/seller/${id}`}>
      <h1>{seller.name}</h1>
      <p className={ui.lead}>
        {roleName(lang, seller.offers[0]!.sellerRole)}. {t("Member since", "सदस्य")} {day(seller.since, lang)}
      </p>

      <section className={ui.section}>
        <h2>{t("Checks passed", "सही रही जाँचें")}</h2>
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
                <strong>{priceRange(offer.pricePaise, offer.pricePaise, lang, offer.intent === "rent")}</strong>,{" "}
                {typeName(lang, offer.type)}, {area(offer.areaSqft, lang)}
              </a>
              <p className={ui.help}>{offer.typedAddress}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className={ui.section}>
        <h2>{t("Reviews after confirmed visits", "पक्की विज़िट के बाद की समीक्षाएँ")}</h2>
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
