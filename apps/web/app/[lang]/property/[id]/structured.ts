import type { Language } from "@/lib/site";
import type { PageData } from "./shown";
import { placeOf } from "./view";

const KINDS: Record<string, string> = { home: "House", flat: "Apartment" };

/** A price holds as long as a confirmation does: 14 days, and two more until the offer is hidden. */
const HOLDS_MS = 16 * 86_400_000;
const until = (confirmed: string) => new Date(Date.parse(confirmed) + HOLDS_MS).toISOString().slice(0, 10);

/** The kind, size, locality and prices as the page shows them. No point on the map and no street. */
export function structured(property: PageData, lang: Language, name: string, url: string) {
  const photo = property.media.find((item) => item.kind === "photo")?.variants?.at(-1)?.url;
  return {
    "@type": "RealEstateListing",
    name,
    url,
    ...(property.postedAt && { datePosted: property.postedAt.slice(0, 10) }),
    ...(photo && { image: new URL(photo, url).href }),
    about: {
      "@type": KINDS[property.type] ?? "Place",
      ...(KINDS[property.type] && {
        floorSize: { "@type": "QuantitativeValue", value: property.areaSqft, unitCode: "FTK" },
        ...(property.bedrooms && { numberOfBedrooms: property.bedrooms }),
      }),
      address: { "@type": "PostalAddress", addressLocality: placeOf(property, lang), addressCountry: "IN" },
    },
    offers: property.sellers.flatMap((seller) =>
      seller.pricePaise === null
        ? []
        : [
            {
              "@type": "Offer",
              price: seller.pricePaise / 100,
              priceCurrency: "INR",
              url,
              availability: "https://schema.org/InStock",
              ...(seller.availabilityConfirmedAt && { priceValidUntil: until(seller.availabilityConfirmedAt) }),
              businessFunction: `http://purl.org/goodrelations/v1#${seller.intent === "rent" ? "LeaseOut" : "Sell"}`,
            },
          ],
    ),
  };
}
