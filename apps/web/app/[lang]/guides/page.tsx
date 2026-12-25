import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Page } from "@/components/page";
import ui from "@/components/ui.module.css";
import { pageData } from "@/lib/page-data";
import { isLanguage } from "@/lib/site";
import { pick } from "@/lib/text";

export async function generateMetadata({ params }: PageProps<"/[lang]/guides">): Promise<Metadata> {
  const { lang } = await params;
  return isLanguage(lang) ? pageData({ lang, path: "/guides", title: pick(lang)("Guides", "मार्गदर्शन") }) : {};
}

export default async function Guides({ params }: PageProps<"/[lang]/guides">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const t = pick(lang);
  const guides: { id: string; heading: string; steps: string[] }[] = [
    {
      id: "land",
      heading: t("How to check land", "ज़मीन कैसे जाँचें"),
      steps: [
        t(
          "Get the khasra number and look it up on Bhuiyan. Compare the name, the area and the map.",
          "खसरा नंबर लें और भुइयाँ पर देखें। नाम, क्षेत्रफल और नक्शा मिलाएँ।",
        ),
        t(
          "Ask for certified copies. What you see online is for information only.",
          "प्रमाणित प्रतियाँ माँगें। ऑनलाइन जानकारी केवल सूचना के लिए होती है।",
        ),
        t(
          "Walk the boundary with the seller and ask the neighbours who uses the land.",
          "विक्रेता के साथ सीमा पर चलें और पड़ोसियों से पूछें कि ज़मीन कौन इस्तेमाल करता है।",
        ),
        t("Ask whether it was converted from farm use, and see the order.", "पूछें कि ज़मीन डायवर्टेड है या नहीं, और आदेश देखें।"),
        t(
          "Ask whether a tribal owner ever held it. Special rules apply, and they can cover plots and houses too.",
          "पूछें कि क्या यह कभी आदिवासी मालिक की थी। इसके लिए खास नियम हैं, जो प्लॉट और मकान पर भी लागू हो सकते हैं।",
        ),
        t(
          "Ask for an encumbrance certificate, to see loans and earlier sales.",
          "भार प्रमाण पत्र माँगें, ताकि कर्ज़ और पुरानी बिक्री दिखे।",
        ),
        t(
          "If someone is cutting many plots from one field, ask for the RERA number.",
          "अगर कोई एक खेत से कई प्लॉट काट रहा है, तो रेरा नंबर माँगें।",
        ),
        t("Have a lawyer read the papers before you pay an advance.", "अग्रिम देने से पहले वकील से कागज़ पढ़वाएँ।"),
      ],
    },
    {
      id: "rent",
      heading: t("How to rent safely", "सुरक्षित किराए पर कैसे लें"),
      steps: [
        t("See the home before you pay anything at all.", "कुछ भी देने से पहले घर देखें।"),
        t(
          "Check that the person letting it is the owner or has the owner’s consent.",
          "जाँचें कि देने वाला मालिक है या उसके पास मालिक की सहमति है।",
        ),
        t(
          "In towns covered by the Chhattisgarh rent law, the deposit can be at most three months’ rent.",
          "छत्तीसगढ़ के किराया कानून वाले शहरों में जमा राशि अधिकतम तीन महीने का किराया हो सकती है।",
        ),
        t(
          "Sign a written, notarised agreement with the rent, deposit and notice period.",
          "किराया, जमा राशि और नोटिस की अवधि के साथ लिखित, नोटरी किया समझौता करें।",
        ),
        t(
          "The police must be told about a new tenant within 7 days.",
          "नए किरायेदार की सूचना 7 दिन में पुलिस को देनी होती है।",
        ),
        t("Take photos of every room on the first day.", "पहले दिन हर कमरे की फ़ोटो लें।"),
      ],
    },
    {
      id: "fraud",
      heading: t("Signs of fraud", "ठगी के संकेत"),
      steps: [
        t(
          "Asking for a gate pass, visit fee or token before you have seen the place.",
          "जगह देखने से पहले गेट पास, विज़िट फ़ीस या टोकन माँगना।",
        ),
        t("Saying they are in the army or abroad and cannot meet.", "कहना कि वे सेना में या विदेश में हैं और मिल नहीं सकते।"),
        t(
          "Sending a QR code so that you can “receive” money. Scanning only ever sends money.",
          "पैसे “पाने” के लिए QR भेजना। स्कैन करने से पैसे केवल जाते हैं।",
        ),
        t("Asking for a one-time code, for any reason.", "किसी भी कारण से ओटीपी माँगना।"),
        t(
          "A price far below everything nearby, and pressure to pay today.",
          "आस-पास से बहुत कम कीमत, और आज ही पैसे देने का दबाव।",
        ),
        t(
          "If you lost money, call 1930 at once and report it at cybercrime.gov.in.",
          "पैसे चले गए हों तो तुरंत 1930 पर कॉल करें और cybercrime.gov.in पर शिकायत करें।",
        ),
      ],
    },
  ];
  return (
    <Page lang={lang} path="/guides" narrow>
      <h1>{t("Guides", "मार्गदर्शन")}</h1>
      <p className={ui.lead}>
        {t(
          "General information, not legal advice. Rules change, so check with a lawyer or the registry.",
          "सामान्य जानकारी, कानूनी सलाह नहीं। नियम बदलते हैं, इसलिए वकील या रजिस्ट्री कार्यालय से पूछें।",
        )}
      </p>
      <div className={ui.text}>
        {guides.map((guide) => (
          <section key={guide.id} id={guide.id}>
            <h2>{guide.heading}</h2>
            <ul>
              {guide.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Page>
  );
}
