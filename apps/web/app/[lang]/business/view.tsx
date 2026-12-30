import ui from "@/components/ui.module.css";
import type { About } from "@/lib/page-data";
import type { Language } from "@/lib/site";
import { businessKind, pick } from "@/lib/text";

export interface Business {
  id: string;
  name: string;
  category: string;
  about: string;
  website: string | null;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
}

export const about = (lang: Language, item: Business): About => ({
  lang,
  path: `/business/${item.id}`,
  title: item.name,
  description: item.about.slice(0, 150),
});

export function BusinessView({ lang, item }: { lang: Language; item: Business }) {
  const t = pick(lang);
  return (
    <div className={ui.parts}>
      <p>
        <a href={`/${lang}/services?category=${item.category}`}>{businessKind(lang, item.category)}</a>
      </p>
      <h1>{item.name}</h1>
      <p className={ui.lead} style={{ whiteSpace: "pre-wrap" }}>
        {item.about}
      </p>
      <ul className={ui.stack}>
        {item.website && (
          <li>
            <a href={item.website} rel="noreferrer nofollow sponsored">
              {t("Their website", "उनकी वेबसाइट")}
            </a>
          </li>
        )}
        {item.phone && (
          <li>
            <a href={`tel:${item.phone}`}>{item.phone}</a>
          </li>
        )}
        {item.latitude !== null && (
          <li>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${item.latitude},${item.longitude}`}
              rel="noreferrer"
            >
              {t("Where they are", "वे कहाँ हैं")}
            </a>
          </li>
        )}
      </ul>
      <p className={ui.help}>
        {t(
          "This business advertises here. We looked at it before its first advert and do not take part in its work.",
          "यह व्यवसाय यहाँ विज्ञापन देता है। पहले विज्ञापन से पहले हमने इसे देखा है और इसके काम में हमारा कोई हिस्सा नहीं है।",
        )}
      </p>
      <p>
        <a href={`/${lang}/report?type=business&id=${item.id}`}>
          {t("Report this business", "इस व्यवसाय की शिकायत करें")}
        </a>
      </p>
    </div>
  );
}
