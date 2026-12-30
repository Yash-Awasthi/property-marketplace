import { money } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { type BUSINESS_KINDS, businessKind, typeName } from "@/lib/text";

/** Usual prices of the visitor's city in rupees. */
export interface Budgets {
  sale?: number[];
  rent?: number[];
}

export interface Menu {
  key: string;
  name: string;
  links: [href: string, name: string][];
}

/** The groups of the header. The city that was chosen last stays chosen in all of them. */
export function menusOf(lang: Language, usual: Budgets = {}): Menu[] {
  const t = pick(lang);
  const find = (query: string, name: string): [string, string] => [`search?${query}`, name];
  const kinds = (intent: string, types: string[]) =>
    types.map((type) => find(`intent=${intent}&type=${type}`, typeName(lang, type)));
  const below = (intent: string, amounts: number[]) =>
    amounts.map((amount) => {
      const limit = money(amount * 100, lang);
      return find(`intent=${intent}&maxPrice=${amount}`, t(`Below ${limit}`, `${limit} से कम`));
    });
  return [
    {
      key: "buy",
      name: t("Buy", "खरीदें"),
      links: [
        find("intent=buy", t("Everything for sale", "बिक्री की सभी संपत्तियाँ")),
        ...kinds("buy", ["home", "flat", "plot", "farmland"]),
        find("intent=buy&seller=owner", t("From owners", "मालिक से")),
        find("intent=buy&stage=ready", t("Ready to move in", "रहने के लिए तैयार")),
        ...below("buy", usual.sale ?? [25_00_000, 50_00_000, 1_00_00_000]),
      ],
    },
    {
      key: "rent",
      name: t("Rent", "किराए पर लें"),
      links: [
        find("intent=rent", t("Everything to rent", "किराए की सभी संपत्तियाँ")),
        ...kinds("rent", ["home", "flat"]),
        find("intent=rent&seller=owner", t("From owners", "मालिक से")),
        find("intent=rent&furnishing=full", t("Furnished", "फ़र्निश्ड")),
        ...below("rent", usual.rent ?? [10_000, 20_000]),
      ],
    },
    {
      key: "pg",
      name: t("PG", "पीजी"),
      links: [
        find("intent=rent&type=pg", t("All PGs", "सभी पीजी")),
        find("intent=rent&type=pg&sharing=1", t("Single room", "अकेला कमरा")),
        find("intent=rent&type=pg&sharing=2", t("Two in a room", "एक कमरे में दो")),
        find("intent=rent&type=pg&meals=1", t("With meals", "खाने के साथ")),
        find("intent=rent&type=pg&maxPrice=8000", t("Below ₹8,000", "₹8,000 से कम")),
      ],
    },
    {
      key: "projects",
      name: t("Projects", "प्रोजेक्ट"),
      links: [
        ["projects", t("All projects", "सभी प्रोजेक्ट")],
        ["projects?ready=now", t("Ready now", "अभी तैयार")],
        ["commercial", t("Shops, offices and buildings", "दुकान, दफ़्तर और इमारतें")],
        ["rera", t("Check RERA", "रेरा जाँचें")],
      ],
    },
    {
      key: "tools",
      name: t("Prices and tools", "कीमतें और टूल"),
      links: [
        ["prices", t("Prices by locality", "इलाके के हिसाब से कीमत")],
        ["tools#value", t("Asking price estimate", "माँगी गई कीमत का अंदाज़ा")],
        ["tools#emi", t("Monthly loan payment (EMI)", "लोन की मासिक किस्त (EMI)")],
        ["tools#cost", t("Cost of buying", "खरीदने का कुल खर्च")],
        ["tools#area", t("Area converter", "क्षेत्रफल बदलें")],
        ["guides", t("Guides", "मार्गदर्शन")],
      ],
    },
    {
      key: "services",
      name: t("Services", "सेवाएँ"),
      links: [
        ["services", t("All services", "सभी सेवाएँ")],
        ...(["interiors", "painter", "movers", "cleaning"] satisfies (keyof typeof BUSINESS_KINDS)[]).map(
          (kind): [string, string] => [`services?category=${kind}`, businessKind(lang, kind)],
        ),
        ["advertise", t("Advertise your business", "अपने व्यवसाय का विज्ञापन दें")],
      ],
    },
    {
      key: "list",
      name: t("List your property", "संपत्ति डालें"),
      links: [
        ["list", t("List a property", "संपत्ति डालें")],
        ["listing-prices", t("What a listing costs", "लिस्टिंग की कीमत")],
        ["account/care", t("Ask us to call you", "हमसे फ़ोन करवाएँ")],
        ["help", t("Help", "मदद")],
      ],
    },
  ];
}
