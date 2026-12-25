import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import { PropertyCard } from "@/components/property-card";
import ui from "@/components/ui.module.css";
import { pageData } from "@/lib/page-data";
import { propertyPath } from "@/lib/paths";
import { load } from "@/lib/server-api";
import { isLanguage, type Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { SearchReply } from "@/lib/types";
import styles from "../projects/projects.module.css";

export async function generateMetadata({ params }: PageProps<"/[lang]/commercial">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLanguage(lang)) return {};
  return pageData({ lang, path: "/commercial", title: pick(lang)("Commercial property", "व्यावसायिक संपत्ति") });
}

function Listings({ lang, data, rent }: { lang: Language; data: SearchReply | null; rent: boolean }) {
  const t = pick(lang);
  if (!data) return <p>{t("Listings could not be loaded.", "लिस्टिंग लोड नहीं हो सकीं।")}</p>;
  if (!data.items.length) return <p>{t("No listings right now.", "अभी कोई लिस्टिंग नहीं है।")}</p>;
  return (
    <div className={styles.list}>
      {data.items.map((item) => (
        <PropertyCard
          layout="tile"
          key={item.id}
          lang={lang}
          href={propertyPath(lang, item)}
          type={item.type}
          address={item.typedAddress}
          place={(lang === "hi" && item.nameHi) || item.nameEn}
          areaSqft={item.areaSqft}
          bedrooms={item.bedrooms}
          prices={[{ low: item.low, high: item.high, rent }]}
          sellers={item.sellers}
          confirmed={item.confirmed}
          frozen={item.frozen}
          photo={item.photo}
          photos={item.photos}
          photoCount={item.photoCount}
        />
      ))}
    </div>
  );
}

export default async function CommercialPage({ params }: PageProps<"/[lang]/commercial">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const find = (intent: string) =>
    load<SearchReply>(`/search?intent=${intent}&type=commercial_unit,building`, lang).catch(() => null);
  const [rent, sale] = await Promise.all([find("rent"), find("sale")]);
  const t = pick(lang);
  const types = [
    ["commercial_unit", t("Search shops and offices", "दुकान और दफ़्तर खोजें")],
    ["building", t("Search whole buildings", "पूरी इमारत खोजें")],
  ];
  const checks = [
    t("Is the area quoted carpet area or built-up area?", "बताया गया क्षेत्र कार्पेट एरिया है या बिल्ट-अप एरिया?"),
    t("How long is the lock-in period?", "लॉक-इन अवधि कितनी है?"),
    t("How much notice must either side give?", "दोनों पक्षों को कितना नोटिस देना होगा?"),
    t("How much does the rent increase each year?", "किराया हर साल कितना बढ़ेगा?"),
    t("What is the maintenance charge and what does it cover?", "रखरखाव शुल्क कितना है और उसमें क्या शामिल है?"),
    t("What power load is sanctioned?", "कितना बिजली लोड मंज़ूर है?"),
    t("How much parking is included?", "कितनी पार्किंग शामिल है?"),
    t("Is there fire department approval?", "क्या अग्निशमन विभाग की मंज़ूरी है?"),
    t("Is your business a permitted use of the premises?", "क्या इस जगह पर आपके कारोबार की अनुमति है?"),
  ];
  return (
    <Page lang={lang} path="/commercial">
      <h1>{t("Commercial property", "व्यावसायिक संपत्ति")}</h1>
      <p className={ui.lead}>{t("Shops, offices and whole buildings.", "दुकान, दफ़्तर और पूरी इमारतें।")}</p>
      {(["rent", "sale"] as const).map((intent) => (
        <section key={intent} className={ui.section}>
          <div className={`${ui.row} ${ui.between}`}>
            <h2>{intent === "rent" ? t("For rent", "किराये पर") : t("For sale", "बिक्री के लिए")}</h2>
            <nav
              className={ui.row}
              aria-label={
                intent === "rent" ? t("Search to rent", "किराये के लिए खोजें") : t("Search to buy", "खरीदने के लिए खोजें")
              }
            >
              {types.map(([type, label]) => (
                <a key={type} href={`/${lang}/search?intent=${intent === "rent" ? "rent" : "buy"}&type=${type}`}>
                  {label}
                </a>
              ))}
            </nav>
          </div>
          <Listings lang={lang} data={intent === "rent" ? rent : sale} rent={intent === "rent"} />
        </section>
      ))}
      <section className={ui.section}>
        <h2>{t("Ask before leasing", "लीज़ से पहले पूछें")}</h2>
        <p>
          {t(
            "Each listing shows these facts and says where one is not given. The rent for each square foot is worked out for every kind of area that is known.",
            "हर लिस्टिंग ये बातें दिखाती है और जो नहीं बताई गई, वह भी लिखती है। प्रति वर्ग फुट किराया हर बताए गए प्रकार के क्षेत्रफल पर निकाला जाता है।",
          )}
        </p>
        <ul className={styles.prose}>
          {checks.map((check) => (
            <li key={check}>{check}</li>
          ))}
        </ul>
      </section>
    </Page>
  );
}
