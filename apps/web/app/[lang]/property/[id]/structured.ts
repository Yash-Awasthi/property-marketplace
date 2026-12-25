import type { Language } from "@/lib/site";
import type { PageData } from "./shown";
import { placeOf } from "./view";

const KINDS: Record<string, string> = { home: "House", flat: "Apartment" };

/** The kind, size, locality and prices as the page shows them. No point on the map and no street. */
export function structured(property: PageData, lang: Language, name: string, url: string) {
  return {
    "@type": "RealEstateListing",
    name,
    url,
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
              businessFunction: `http://purl.org/goodrelations/v1#${seller.intent === "rent" ? "LeaseOut" : "Sell"}`,
            },
          ],
    ),
  };
}
