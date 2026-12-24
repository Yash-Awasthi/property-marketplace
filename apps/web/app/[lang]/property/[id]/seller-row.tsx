import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { checkLimit, checkName, pick, roleName } from "@/lib/text";
import type { Property, Seller } from "@/lib/types";
import { Costs } from "./costs";
import { Contact } from "./parts";
import styles from "./property.module.css";

export function SellerRow({ seller, lang, property }: { seller: Seller; lang: Language; property: Property }) {
  const t = pick(lang);
  const rent = seller.intent === "rent";
  const badges = [
    ...seller.checks.map((check) => ({
      ...check,
      how:
        check.provider === "document_review"
          ? t("Papers reviewed by our staff", "हमारे कर्मचारी ने कागज़ देखे")
          : check.provider,
    })),
    ...seller.authority.map((check) => ({
      ...check,
      expiresAt: null,
      how: t("Reviewed by our staff", "हमारे कर्मचारी ने देखा"),
    })),
    ...(seller.liveVideoAt
      ? [
          {
            kind: "live_video",
            checkedAt: seller.liveVideoAt,
            expiresAt: null,
            how: t("Live video with our staff", "हमारे कर्मचारी के साथ लाइव वीडियो"),
          },
        ]
      : []),
  ];
  return (
    <li>
      <div className={styles.who}>
        <h3>
          <a href={`/${lang}/seller/${seller.sellerId}`}>{seller.name}</a>
        </h3>
        <p>
          {roleName(lang, seller.role)}, {rent ? t("for rent", "किराए के लिए") : t("for sale", "बिक्री के लिए")}
          {seller.reviews.count > 0 &&
            t(
              `. Rated ${seller.reviews.average} of 5 by ${seller.reviews.count}`,
              `। ${seller.reviews.count} लोगों की रेटिंग ${seller.reviews.average}/5`,
            )}
        </p>
      </div>
      <Costs seller={seller} lang={lang} property={property} />
      <div className={styles.badges}>
        {badges.map((badge) => (
          <details key={`${badge.kind}-${badge.how}`}>
            <summary>{checkName(lang, badge.kind)}</summary>
            <p>
              {badge.how}, {day(badge.checkedAt, lang)}.
              {badge.expiresAt && ` ${t("Valid until", "मान्य तब तक")} ${day(badge.expiresAt, lang)}.`}
            </p>
            <p>{checkLimit(lang, badge.kind)}</p>
          </details>
        ))}
        {seller.siteVisit && (
          <p>
            {t("Staff visit", "कर्मचारी की विज़िट")} {day(seller.siteVisit.visitedAt, lang)} ({seller.siteVisit.staff})
          </p>
        )}
      </div>
      {seller.description && <p className={styles.words}>{seller.description}</p>}
      {(property.rules?.papers.length ?? 0) > 0 && (
        <details className={styles.words}>
          <summary>
            {t("Papers:", "कागज़:")}{" "}
            {t(
              `${seller.papers.filter((paper) => paper.result === "passed").length} of ${property.rules!.papers.length} reviewed`,
              `${property.rules!.papers.length} में से ${seller.papers.filter((paper) => paper.result === "passed").length} जाँचे गए`,
            )}
          </summary>
          <ul>
            {property.rules!.papers.map((paper) => {
              const state = seller.papers.find((item) => item.kind === paper.kind)?.result;
              return (
                <li key={paper.kind}>
                  {paper[lang]}:{" "}
                  <strong>
                    {state === "passed"
                      ? t("reviewed", "जाँचा गया")
                      : state === "pending"
                        ? t("given, not reviewed yet", "दिया गया, जाँच बाकी")
                        : t("missing, ask the seller", "नहीं दिया, विक्रेता से माँगें")}
                  </strong>
                </li>
              );
            })}
          </ul>
        </details>
      )}
      <div className={styles.contact}>
        {!property.frozen && <Contact lang={lang} offerId={seller.offerId} name={seller.name} />}
        <a href={`/${lang}/report?type=offer&id=${seller.offerId}`}>{t("Report", "शिकायत")}</a>
      </div>
    </li>
  );
}
