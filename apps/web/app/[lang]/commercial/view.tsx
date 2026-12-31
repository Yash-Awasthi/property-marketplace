import { cardOf, PropertyCard } from "@/components/property-card";
import { TopCard } from "@/components/top-card";
import ui from "@/components/ui.module.css";
import type { About } from "@/lib/page-data";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { SearchReply } from "@/lib/types";
import styles from "../projects/projects.module.css";

function Listings({ lang, data, rent }: { lang: Language; data: SearchReply | null; rent: boolean }) {
  const t = pick(lang);
  if (!data) return <p>{t("Listings could not be loaded.", "लिस्टिंग लोड नहीं हो सकीं।")}</p>;
  if (!data.items.length && !data.top.length) return <p>{t("No listings right now.", "अभी कोई लिस्टिंग नहीं है।")}</p>;
  return (
    <div className={styles.list} data-beside={rent ? "" : undefined}>
      {data.top.map((item) => (
        <TopCard layout="tile" key={item.id} lang={lang} item={item} rent={rent} />
      ))}
      {data.items.slice(0, Math.max(0, 6 - data.top.length)).map((item) => (
        <PropertyCard layout="tile" key={item.id} {...cardOf(lang, item, rent)} />
      ))}
    </div>
  );
}

export const about = (lang: Language): About => ({
  lang,
  path: "/commercial",
  title: pick(lang)("Commercial property", "व्यावसायिक संपत्ति"),
});

export function CommercialView({
  lang,
  rent,
  sale,
}: {
  lang: Language;
  rent: SearchReply | null;
  sale: SearchReply | null;
}) {
  const t = pick(lang);
  const types = [
    ["commercial_unit", t("Search shops and offices", "दुकान और दफ़्तर खोजें")],
    ["building", t("Search whole buildings", "पूरी इमारत खोजें")],
  ];
  const checks = [
    t("Is the area quoted carpet area or built-up area?", "बताया गया क्षेत्र कार्पेट क्षेत्रफल है या बिल्ट-अप क्षेत्रफल?"),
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
    <div className={ui.parts}>
      <h1>{t("Commercial property", "व्यावसायिक संपत्ति")}</h1>
      <p className={ui.lead}>{t("Shops, offices and whole buildings.", "दुकान, दफ़्तर और पूरी इमारतें।")}</p>
      {(["rent", "sale"] as const).map((intent) => (
        <section key={intent} className={ui.section} data-wide="">
          <div className={`${ui.row} ${ui.between}`}>
            <h2>{intent === "rent" ? t("For rent", "किराए पर") : t("For sale", "बिक्री के लिए")}</h2>
            <nav
              className={ui.row}
              aria-label={
                intent === "rent" ? t("Search to rent", "किराए के लिए खोजें") : t("Search to buy", "खरीदने के लिए खोजें")
              }
            >
              {types.map(([type, label]) => (
                <a
                  key={type}
                  className={ui.go}
                  href={`/${lang}/search?intent=${intent === "rent" ? "rent" : "buy"}&type=${type}`}
                >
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
        <ul className={ui.points}>
          {checks.map((check) => (
            <li key={check}>{check}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
