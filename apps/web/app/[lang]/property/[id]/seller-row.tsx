import type { ReactNode } from "react";
import ui from "@/components/ui.module.css";
import { VerifiedSeller } from "@/components/verified-seller";
import { answerTime } from "@/lib/answer-time";
import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { answerName, checkLimit, checkName, ownershipName, pick, roleFor } from "@/lib/text";
import { Beds } from "./beds";
import { Costs } from "./costs";
import styles from "./property.module.css";
import type { PageData, ShownSeller } from "./shown";

interface Props {
  seller: ShownSeller;
  lang: Language;
  property: PageData;
  contact: ReactNode;
  first: boolean;
}

export function SellerRow({ seller, lang, property, contact, first }: Props) {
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
  ].sort((a, b) => (b.checkedAt ?? "").localeCompare(a.checkedAt ?? ""));
  const { rules } = property;
  const asked = new Set(rules?.papers.map((paper) => paper.kind));
  const passed = seller.papers.filter((paper) => paper.result === "passed" && asked.has(paper.kind)).length;
  return (
    <li data-first={first ? "" : undefined}>
      <div className={styles.about}>
        <div className={styles.who}>
          <h3>
            <a href={`/${lang}/seller/${seller.sellerId}`}>{seller.name}</a>
            {seller.office && `, ${seller.office}`}
          </h3>
          <p>
            {seller.proven ? (
              <strong>{t("Owner, papers checked", "मालिक, कागज़ जाँचे गए")}</strong>
            ) : (
              roleFor(lang, seller.role, property.type)
            )}
            , {rent ? t("for rent", "किराए के लिए") : t("for sale", "बिक्री के लिए")}
            {seller.reviews &&
              seller.reviews.count > 0 &&
              t(
                `. Rated ${seller.reviews.average} of 5 by ${seller.reviews.count}`,
                `। ${seller.reviews.count} लोगों की रेटिंग ${seller.reviews.average}/5`,
              )}
          </p>
          {typeof seller.answerMinutes === "number" && <p>{answerTime(seller.answerMinutes, lang)}</p>}
        </div>
        <div className={styles.checks}>
          {seller.verified && <VerifiedSeller lang={lang} deals={seller.deals ?? 3} />}
          {badges.map((badge) => (
            <details key={`${badge.kind}-${badge.how}`}>
              <summary>
                {checkName(lang, badge.kind)}
                {badge.checkedAt && <time dateTime={badge.checkedAt}>{day(badge.checkedAt, lang)}</time>}
              </summary>
              <p>
                {badge.how}.{badge.expiresAt && ` ${t("Valid until", "कब तक मान्य")} ${day(badge.expiresAt, lang)}.`}
              </p>
              <p>{checkLimit(lang, badge.kind)}</p>
            </details>
          ))}
          {seller.siteVisit && (
            <p>
              {t("Staff visit", "कर्मचारी की विज़िट")} {day(seller.siteVisit.visitedAt, lang)}
            </p>
          )}
        </div>
        {seller.description && <p className={styles.words}>{seller.description}</p>}
        {seller.ownership && (
          <div className={styles.words}>
            <p>
              {t("What the seller says about ownership", "मालिकाना हक के बारे में विक्रेता का कहना")}
              {seller.ownershipAt && `, ${day(seller.ownershipAt, lang)}`}.{" "}
              {t("We have not checked these answers.", "हमने इन जवाबों की जाँच नहीं की है।")}
            </p>
            <dl className={ui.facts}>
              {(["allAgree", "ownerDied", "loan", "courtCase"] as const).map((key) => (
                <div key={key}>
                  <dt>{ownershipName(lang, key)}</dt>
                  <dd>{answerName(lang, seller.ownership![key])}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {rules && rules.papers.length > 0 && (
          <details className={styles.words}>
            <summary>
              {t("Papers:", "कागज़:")}{" "}
              {t(`${passed} of ${rules.papers.length} reviewed`, `${rules.papers.length} में से ${passed} जाँचे गए`)}
            </summary>
            <ul>
              {rules.papers.map((paper) => {
                const state = seller.papers.find((item) => item.kind === paper.kind)?.result;
                return (
                  <li key={paper.kind} data-state={state === "passed" || state === "pending" ? state : "missing"}>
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
      </div>
      <div className={styles.deal}>
        {property.type === "pg" ? (
          <Beds seller={seller} lang={lang} />
        ) : (
          <Costs seller={seller} lang={lang} property={property} open={first} />
        )}
        <div className={styles.contact}>
          {property.preview ? (
            <p className={ui.help}>{t("Buyers can contact you here.", "खरीदार यहाँ से आपसे संपर्क कर सकते हैं।")}</p>
          ) : (
            <>
              {!property.frozen && contact}
              <a href={`/${lang}/report?type=offer&id=${seller.offerId}`}>{t("Report", "शिकायत")}</a>
            </>
          )}
        </div>
      </div>
    </li>
  );
}
