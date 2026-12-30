import ui from "@/components/ui.module.css";
import type { About } from "@/lib/page-data";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";

export const about = (lang: Language): About => ({
  lang,
  path: "/help",
  title: pick(lang)("Help", "मदद"),
  description: pick(lang)(
    "Answers about listing, checks, payments, refunds and signing in, and how to reach customer care.",
    "लिस्टिंग, जाँच, भुगतान, पैसे वापसी और साइन इन के जवाब, और ग्राहक सेवा तक पहुँचने का तरीका।",
  ),
});

export interface CareFacts {
  email: string | null;
  phone: string | null;
  officer: string | null;
  from: number;
  to: number;
}

export function HelpView({ lang, care }: { lang: Language; care: CareFacts | null }) {
  const t = pick(lang);
  const groups: [string, string, [string, string][]][] = [
    [
      "listing",
      t("Listing a property", "संपत्ति की लिस्टिंग"),
      [
        [
          t("How do I list my property?", "मैं अपनी संपत्ति कैसे डालूँ?"),
          t(
            "Choose “List your property”, say what and where it is, and add photos, the price and your papers. You can stop at any step and go on later.",
            "“संपत्ति डालें” चुनें, बताएँ कि क्या और कहाँ है, और फ़ोटो, कीमत और कागज़ जोड़ें। किसी भी चरण पर रुककर बाद में आगे बढ़ सकते हैं।",
          ),
        ],
        [
          t("Somebody already listed my property. What now?", "मेरी संपत्ति किसी और ने डाल दी है। अब क्या?"),
          t(
            "Open its page and choose “This is my property”. After your papers are checked you see every offer of it and can have those of others taken down.",
            "उसका पेज खोलें और “यह मेरी संपत्ति है” चुनें। कागज़ जाँचे जाने पर आप उसके सभी प्रस्ताव देखते हैं और दूसरों के हटवा सकते हैं।",
          ),
        ],
        [
          t("Who sees my phone number?", "मेरा फ़ोन नंबर कौन देखता है?"),
          t(
            "Nobody on the site. Buyers write and call through the site.",
            "साइट पर कोई नहीं। खरीदार साइट के ज़रिए लिखते और कॉल करते हैं।",
          ),
        ],
      ],
    ],
    [
      "approval",
      t("Checks and approval", "जाँच और मंज़ूरी"),
      [
        [
          t("Why is my listing not public yet?", "मेरी लिस्टिंग अभी सबको क्यों नहीं दिख रही?"),
          t(
            "Open it under “My offers”. The list of checks says which one waits, and whether it waits for you or for us.",
            "“मेरे प्रस्ताव” में उसे खोलें। जाँचों की सूची बताती है कि कौन सी बाकी है, और वह आप पर रुकी है या हम पर।",
          ),
        ],
        [
          t("What if a check does not pass?", "कोई जाँच सही न हो तो?"),
          t(
            "You see the reason there. You can correct it and send it again, or appeal, and another person decides.",
            "कारण वहीं दिखता है। आप उसे ठीक करके फिर भेज सकते हैं, या अपील कर सकते हैं, जिसका फ़ैसला कोई और व्यक्ति करता है।",
          ),
        ],
      ],
    ],
    [
      "payment",
      t("Payments and refunds", "भुगतान और पैसे वापसी"),
      [
        [
          t("Does a payment make my listing rank higher?", "क्या पैसे देने से मेरी लिस्टिंग ऊपर आती है?"),
          t(
            "No. Paid places are marked as adverts and stand apart from the results.",
            "नहीं। पैसे वाली जगहें विज्ञापन के रूप में लिखी जाती हैं और नतीजों से अलग रहती हैं।",
          ),
        ],
        [
          t("Where are my bills and refunds?", "मेरे बिल और वापसी कहाँ दिखते हैं?"),
          t(
            "Under “Payments” in your account. A refund goes back to the way you paid.",
            "आपके खाते में “भुगतान” में। पैसे उसी तरीके से लौटते हैं जिससे आपने दिए थे।",
          ),
        ],
        [
          t("Somebody asks me to pay before a visit.", "कोई देखने से पहले पैसे माँग रहा है।"),
          t(
            "Do not pay. Report the person. We never ask for money for a visit, a code or a refund.",
            "पैसे न दें। उस व्यक्ति की शिकायत करें। हम विज़िट, कोड या वापसी के लिए कभी पैसे नहीं माँगते।",
          ),
        ],
      ],
    ],
    [
      "sign-in",
      t("Signing in", "साइन इन"),
      [
        [
          t("The code does not come.", "कोड नहीं आ रहा।"),
          t(
            "Wait a minute and ask for a new one. Check that the number is right and the phone has signal. A code by email works too, if your account has one.",
            "एक मिनट रुककर नया कोड माँगें। देखें कि नंबर सही है और फ़ोन में सिग्नल है। खाते में ईमेल हो तो ईमेल पर भी कोड आता है।",
          ),
        ],
        [
          t("I lost my number.", "मेरा नंबर खो गया।"),
          t(
            "Sign in with your email or a passkey and change the number in the settings. With neither, write to us by email.",
            "ईमेल या पासकी से साइन इन करके सेटिंग में नंबर बदलें। दोनों न हों, तो हमें ईमेल लिखें।",
          ),
        ],
      ],
    ],
  ];
  return (
    <div className={ui.parts}>
      <h1>{t("Help", "मदद")}</h1>
      <nav className={ui.links} style={{ marginTop: 22 }} aria-label={t("Topics", "विषय")}>
        {groups.map(([id, name]) => (
          <a key={id} href={`#${id}`}>
            {name}
          </a>
        ))}
      </nav>
      {groups.map(([id, name, questions]) => (
        <section key={id} id={id} className={ui.section}>
          <h2>{name}</h2>
          <div className={ui.asked}>
            {questions.map(([question, answer]) => (
              <details key={question}>
                <summary>{question}</summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
      ))}
      <section className={ui.section} id="write">
        <h2>{t("Still open?", "फिर भी सवाल है?")}</h2>
        <p>
          {t(
            "Write to customer care. You see the answer here and get a notice. Owners can also ask us to call.",
            "ग्राहक सेवा को लिखें। जवाब यहीं दिखता है और सूचना मिलती है। मालिक हमसे कॉल भी माँग सकते हैं।",
          )}
        </p>
        <div className={ui.row}>
          <a className={ui.button} href={`/${lang}/account/care`}>
            {t("Write to us", "हमें लिखें")}
          </a>
          <a href={`/${lang}/report`}>{t("Report a person or a listing", "व्यक्ति या लिस्टिंग की शिकायत करें")}</a>
        </div>
        {care?.email && (
          <p>
            {t("You cannot sign in? Write to", "साइन इन नहीं हो रहा? यहाँ लिखें:")}{" "}
            <a href={`mailto:${care.email}`}>{care.email}</a>
          </p>
        )}
        {care?.phone && (
          <p>
            {t("Phone", "फ़ोन")} <a href={`tel:${care.phone.replace(/[^+\d]/g, "")}`}>{care.phone}</a>
          </p>
        )}
        {care && (
          <p className={ui.help}>
            {t(
              `We answer from ${care.from}:00 to ${care.to}:00 in India time.`,
              `हम भारतीय समय ${care.from}:00 से ${care.to}:00 तक जवाब देते हैं।`,
            )}{" "}
            {care.officer && t(`Grievance officer: ${care.officer}.`, `शिकायत अधिकारी: ${care.officer}।`)}
          </p>
        )}
      </section>
    </div>
  );
}
