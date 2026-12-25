import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { Scroll } from "@/components/scroll";
import ui from "@/components/ui.module.css";
import { confirmedOn } from "@/lib/compare";
import { area, day, priceRange } from "@/lib/format";
import { propertyPath } from "@/lib/paths";
import { loadOrNull } from "@/lib/server-api";
import { isLanguage } from "@/lib/site";
import { factName, factValue, pick, typeName } from "@/lib/text";
import type { CompareCard } from "@/lib/types";
import { Remove } from "./remove";

export async function generateMetadata({ params }: PageProps<"/[lang]/compare">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? { title: pick(lang)("Compare", "तुलना"), robots: { index: false } } : {};
}

export default async function ComparePage({ params, searchParams }: PageProps<"/[lang]/compare">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const t = pick(lang);
  const { ids } = await searchParams;
  const wanted = typeof ids === "string" ? ids : "";
  const mine = !wanted && (await cookies()).has("signed_in");
  const from = wanted ? `/properties?ids=${encodeURIComponent(wanted)}` : mine ? "/me/comparison" : null;
  const reply = from ? await loadOrNull<{ items: CompareCard[] }>(from, lang, mine).catch(() => null) : null;
  const items = reply?.items ?? [];
  const unknown = <span className={ui.help}>{t("Not given", "नहीं बताया")}</span>;
  const gone = <span className={ui.help}>{t("Not available", "अब उपलब्ध नहीं")}</span>;
  const price = (low: number | null, high: number | null, rent: boolean) =>
    low === null || high === null ? t("Not offered", "उपलब्ध नहीं") : priceRange(low, high, lang, rent);
  const confirmed = (item: CompareCard) => {
    const at = confirmedOn(item);
    return at ? day(at, lang) : gone;
  };
  const facts = [...new Set(items.flatMap((item) => Object.keys(item.details)))].filter(
    (key) => !["area", "demonstration"].includes(key),
  );

  return (
    <Page lang={lang} path={`/compare${wanted ? `?ids=${wanted}` : ""}`}>
      <h1>{t("Compare properties", "संपत्तियों की तुलना")}</h1>
      {items.length ? (
        <Scroll label={t("Compare properties", "संपत्तियों की तुलना")}>
          <table className={ui.table}>
            <thead>
              <tr>
                <th scope="col">
                  <span className={ui.hidden}>{t("Fact", "जानकारी")}</span>
                </th>
                {items.map((item) => (
                  <th key={item.id} scope="col">
                    <a href={propertyPath(lang, item)}>
                      {typeName(lang, item.type)}, {(lang === "hi" && item.nameHi) || item.nameEn}
                    </a>
                    <Remove
                      lang={lang}
                      id={item.id}
                      ids={items.map((other) => other.id)}
                      fromAddress={Boolean(wanted)}
                      name={`${typeName(lang, item.type)}, ${(lang === "hi" && item.nameHi) || item.nameEn}`}
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(
                [
                  [
                    t("To buy", "खरीदने की कीमत"),
                    (item) => (item.page === "closed" ? gone : price(item.saleLow, item.saleHigh, false)),
                  ],
                  [
                    t("To rent", "किराया"),
                    (item) => (item.page === "closed" ? gone : price(item.rentLow, item.rentHigh, true)),
                  ],
                  [t("Area", "क्षेत्रफल"), (item) => area(item.areaSqft, lang, item.type === "farmland")],
                  [t("Bedrooms", "बेडरूम"), (item) => item.bedrooms ?? unknown],
                  [t("Address", "पता"), (item) => item.typedAddress || gone],
                  [t("Sellers", "विक्रेता"), (item) => (item.page === "closed" ? gone : item.sellers)],
                  [t("Confirmed available", "उपलब्धता की पुष्टि"), confirmed],
                  ...facts.map(
                    (key) =>
                      [
                        factName(lang, key),
                        (item: CompareCard) =>
                          item.details[key] === undefined ? unknown : factValue(lang, String(item.details[key])),
                      ] as const,
                  ),
                ] as (readonly [string, (item: CompareCard) => React.ReactNode])[]
              ).map(([name, value]) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  {items.map((item) => (
                    <td key={item.id}>{value(item)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      ) : (
        <p className={ui.lead}>
          {t(
            "Open a property and choose “Compare”. You can compare up to four.",
            "कोई संपत्ति खोलें और “तुलना करें” चुनें। चार तक की तुलना हो सकती है।",
          )}{" "}
          <a href={`/${lang}/search`}>{t("Search", "खोजें")}</a>
        </p>
      )}
    </Page>
  );
}
