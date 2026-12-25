import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import ui from "@/components/ui.module.css";
import { pageData } from "@/lib/page-data";
import { isLanguage } from "@/lib/site";
import { pick } from "@/lib/text";
import styles from "../projects/projects.module.css";

export async function generateMetadata({ params }: PageProps<"/[lang]/rera">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLanguage(lang)) return {};
  return pageData({ lang, path: "/rera", title: pick(lang)("How to check RERA", "RERA कैसे जाँचें") });
}

export default async function ReraPage({ params }: PageProps<"/[lang]/rera">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const t = pick(lang);
  const sites = [
    [t("Chhattisgarh RERA", "छत्तीसगढ़ RERA"), "https://rera.cgstate.gov.in"],
    [t("Uttar Pradesh RERA", "उत्तर प्रदेश RERA"), "https://www.up-rera.in"],
  ];
  const steps = [
    t("Open the official site of the state where the property is.", "जिस राज्य में संपत्ति है, उसकी आधिकारिक साइट खोलें।"),
    t("Find the search for registered projects or agents.", "पंजीकृत प्रोजेक्ट या एजेंट की खोज ढूँढें।"),
    t(
      "Search by registration number. If you do not have it, search by project name.",
      "पंजीकरण नंबर से खोजें। नंबर न हो तो प्रोजेक्ट के नाम से खोजें।",
    ),
    t(
      "Open the record and check that the name, place and promoter match what you were told.",
      "रिकॉर्ड खोलें और देखें कि नाम, जगह और प्रमोटर वही हैं जो आपको बताए गए थे।",
    ),
  ];
  const compare = [
    t(
      "Promoter: the same firm that is selling and taking your money.",
      "प्रमोटर: वही फ़र्म जो बेच रही है और आपसे पैसे ले रही है।",
    ),
    t(
      "Approved plan: tower, floor, unit and area match the offer.",
      "स्वीकृत नक्शा: टावर, मंज़िल, यूनिट और क्षेत्र ऑफ़र से मिलते हैं।",
    ),
    t(
      "Completion date: compare it with the date you were promised.",
      "पूरा होने की तारीख: इसे आपको बताई गई तारीख से मिलाएँ।",
    ),
    t(
      "Quarterly progress: whether updates are filed and match the work on site.",
      "तिमाही प्रगति: अपडेट दर्ज हैं या नहीं और साइट के काम से मिलते हैं या नहीं।",
    ),
    t("Complaints: cases and orders against the project or promoter.", "शिकायतें: प्रोजेक्ट या प्रमोटर के खिलाफ़ मामले और आदेश।"),
    t(
      "Designated collection account: pay only into the project account shown in the record.",
      "निर्धारित कलेक्शन खाता: पैसे केवल रिकॉर्ड में दिखाए प्रोजेक्ट खाते में ही जमा करें।",
    ),
  ];
  return (
    <Page lang={lang} path="/rera" narrow>
      <h1>{t("How to check with RERA", "RERA से जाँच कैसे करें")}</h1>
      <p className={ui.lead}>
        {t(
          "This is not a government site. It does not copy or certify the official record. The official RERA site decides.",
          "यह सरकारी साइट नहीं है। यह आधिकारिक रिकॉर्ड की नकल या पुष्टि नहीं करती। आधिकारिक RERA साइट ही मान्य है।",
        )}
      </p>
      <section className={ui.section}>
        <h2>{t("What RERA is", "RERA क्या है")}</h2>
        <p>
          {t(
            "RERA is the Real Estate (Regulation and Development) Act, 2016. Each state has a regulator that registers projects and agents, publishes their records and hears complaints. Not every property needs registration.",
            "RERA यानी रियल एस्टेट (विनियमन और विकास) अधिनियम, 2016। हर राज्य का नियामक प्रोजेक्ट और एजेंट पंजीकृत करता है, उनके रिकॉर्ड प्रकाशित करता है और शिकायतें सुनता है। हर संपत्ति का पंजीकरण ज़रूरी नहीं होता।",
          )}
        </p>
      </section>
      <section className={ui.section}>
        <h2>{t("Official sites", "आधिकारिक साइटें")}</h2>
        <ul className={styles.prose}>
          {sites.map(([label, url]) => (
            <li key={url}>
              {label}: <a href={url}>{url}</a>
            </li>
          ))}
        </ul>
      </section>
      <section className={ui.section}>
        <h2>{t("Search for a project, builder or agent", "प्रोजेक्ट, बिल्डर या एजेंट खोजें")}</h2>
        <ol className={styles.prose}>
          {steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </section>
      <section className={ui.section}>
        <h2>{t("What to compare", "क्या मिलाकर देखें")}</h2>
        <ul className={styles.prose}>
          {compare.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>
      <section className={ui.section}>
        <h2>{t("QR codes", "QR कोड")}</h2>
        <p>
          {t(
            "If an advertisement has a QR code, scan it and check the web address before trusting the page. It should open the official site listed above. If in doubt, type the address yourself and search there.",
            "विज्ञापन में QR कोड हो तो उसे स्कैन करें और पेज पर भरोसा करने से पहले वेब पता जाँचें। वह ऊपर दी गई आधिकारिक साइट ही होनी चाहिए। संदेह हो तो पता खुद टाइप करके वहाँ खोजें।",
          )}
        </p>
      </section>
      <section className={ui.section}>
        <h2>{t("How to complain", "शिकायत कैसे करें")}</h2>
        <p>
          {t(
            "Use the complaint section of the official site of the state where the property is, and follow its current instructions. Keep your agreement, receipts, advertisements and messages.",
            "जिस राज्य में संपत्ति है, उसकी आधिकारिक साइट के शिकायत सेक्शन में जाएँ और वहाँ के मौजूदा निर्देश मानें। अनुबंध, रसीदें, विज्ञापन और संदेश संभालकर रखें।",
          )}
        </p>
      </section>
    </Page>
  );
}
