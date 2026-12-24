"use client";

import { Badge, toneOf, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import { area, day, priceRange } from "@/lib/format";
import { pick, statusName, typeName } from "@/lib/text";
import type { SectionProps } from "../[[...path]]/page";

interface Row {
  id: string;
  propertyId: string;
  intent: string;
  status: string;
  pricePaise: number | null;
  closedReason: string | null;
  availabilityConfirmedAt: string | null;
  type: string;
  typedAddress: string;
  areaSqft: number;
  nameEn: string;
  nameHi: string | null;
  checksLeft: number;
}

export function Offers({ lang }: SectionProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Row[] }>("/me/offers");
  return (
    <>
      <div className={`${ui.row} ${ui.between}`}>
        <h1>{t("My offers", "मेरे प्रस्ताव")}</h1>
        <a className={ui.button} href={`/${lang}/list`}>
          {t("List a property", "संपत्ति डालें")}
        </a>
      </div>
      <div className={ui.section}>
        {!data && <Waiting error={error} lang={lang} retry={reload} />}
        {data?.items.length === 0 && (
          <p>
            {t(
              "You have not listed anything. It is free, and one property needs about ten minutes.",
              "आपने अभी कुछ नहीं डाला। यह मुफ़्त है और लगभग दस मिनट लगते हैं।",
            )}
          </p>
        )}
        <ul className={ui.items}>
          {data?.items.map((offer) => (
            <li key={offer.id}>
              <div className={`${ui.row} ${ui.between}`}>
                <a href={`/${lang}/account/offers/${offer.id}`}>
                  <strong>
                    {typeName(lang, offer.type)}, {(lang === "hi" && offer.nameHi) || offer.nameEn}
                  </strong>
                </a>
                <Badge tone={toneOf(offer.status)}>
                  {offer.status === "closed" && offer.closedReason
                    ? statusName(lang, offer.closedReason)
                    : statusName(lang, offer.status)}
                </Badge>
              </div>
              <p>
                {offer.pricePaise
                  ? priceRange(offer.pricePaise, offer.pricePaise, lang, offer.intent === "rent")
                  : t("No price yet", "अभी कीमत नहीं")}
                , {area(offer.areaSqft, lang)}
              </p>
              <p className={ui.help}>
                {offer.typedAddress}
                {offer.status === "checking" &&
                  offer.checksLeft > 0 &&
                  t(`. ${offer.checksLeft} checks left`, `। ${offer.checksLeft} जाँचें बाकी`)}
                {offer.status === "live" &&
                  offer.availabilityConfirmedAt &&
                  t(
                    `. Confirmed ${day(offer.availabilityConfirmedAt, lang)}`,
                    `। पुष्टि ${day(offer.availabilityConfirmedAt, lang)}`,
                  )}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
