import ui from "@/components/ui.module.css";
import type { About } from "@/lib/page-data";
import type { Language } from "@/lib/site";
import { BUSINESS_KINDS, businessKind, pick } from "@/lib/text";

export interface Services {
  open: boolean;
  items: { id: string; name: string; category: string; about: string }[];
}

export const about = (lang: Language, plain: boolean): About => ({
  lang,
  path: "/services",
  title: pick(lang)("Services for your home", "आपके घर के लिए सेवाएँ"),
  description: pick(lang)(
    "Painters, movers, interiors and other local businesses that advertise here.",
    "पेंटर, सामान ले जाने वाले, इंटीरियर और दूसरे स्थानीय व्यवसाय जो यहाँ विज्ञापन देते हैं।",
  ),
  index: plain,
});

export function ServicesView({ lang, reply, category }: { lang: Language; reply: Services | null; category: string }) {
  const t = pick(lang);
  return (
    <div className={ui.parts}>
      <h1>{t("Services for your home", "आपके घर के लिए सेवाएँ")}</h1>
      <p className={ui.lead}>
        {t(
          "Local businesses that advertise here now, by name. They pay for their adverts, and this order cannot be bought.",
          "स्थानीय व्यवसाय जो अभी यहाँ विज्ञापन देते हैं, नाम के क्रम में। वे विज्ञापन के पैसे देते हैं, पर यह क्रम खरीदा नहीं जा सकता।",
        )}
      </p>
      <form action={`/${lang}/services`} className={ui.row} style={{ marginTop: 24 }}>
        <label className={ui.field}>
          {t("Kind", "प्रकार")}
          <select name="category" defaultValue={category} className={ui.input}>
            <option value="">{t("All", "सभी")}</option>
            {Object.keys(BUSINESS_KINDS).map((key) => (
              <option key={key} value={key}>
                {businessKind(lang, key)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={ui.button}>
          {t("Show", "दिखाएँ")}
        </button>
      </form>
      {reply && reply.items.length === 0 && (
        <p className={ui.note}>{t("No business advertises here now.", "अभी यहाँ कोई व्यवसाय विज्ञापन नहीं देता।")}</p>
      )}
      <ul className={ui.items} data-beside="">
        {reply?.items.map((item) => (
          <li key={item.id}>
            <a href={`/${lang}/business/${item.id}`}>
              <strong>{item.name}</strong>
            </a>
            <p className={ui.help}>{businessKind(lang, item.category)}</p>
            <p>{item.about.slice(0, 200)}</p>
          </li>
        ))}
      </ul>
      {reply?.open && (
        <p>
          <a href={`/${lang}/advertise`}>{t("Advertise your business", "अपने व्यवसाय का विज्ञापन दें")}</a>
        </p>
      )}
    </div>
  );
}
