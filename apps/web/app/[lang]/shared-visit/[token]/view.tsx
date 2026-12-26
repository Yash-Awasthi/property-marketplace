import ui from "@/components/ui.module.css";
import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";

export interface Shared {
  startsAt: string;
  firstName: string;
  address: string;
  latitude: number;
  longitude: number;
}

export function SharedVisitView({ lang, visit }: { lang: Language; visit: Shared | null }) {
  const t = pick(lang);
  return (
    <>
      {visit ? (
        <>
          <h1>{t("A visit shared with you", "आपके साथ साझा की गई विज़िट")}</h1>
          <p className={ui.lead}>
            {t(
              "Someone who trusts you wants you to know where they will be.",
              "कोई आप पर भरोसा करता है और बताना चाहता है कि वे कहाँ होंगे।",
            )}
          </p>
          <dl className={`${ui.facts} ${ui.section}`}>
            <div>
              <dt>{t("When", "कब")}</dt>
              <dd>{dayTime(visit.startsAt, lang)}</dd>
            </div>
            <div>
              <dt>{t("Where", "कहाँ")}</dt>
              <dd>{visit.address}</dd>
            </div>
            <div>
              <dt>{t("Meeting", "किससे मिलना है")}</dt>
              <dd>{visit.firstName}</dd>
            </div>
          </dl>
          <p>
            <a
              href={`https://www.openstreetmap.org/?mlat=${visit.latitude}&mlon=${visit.longitude}#map=17/${visit.latitude}/${visit.longitude}`}
              rel="noreferrer"
            >
              {t("Show on a map", "नक्शे पर देखें")}
            </a>
          </p>
          <p className={ui.section}>{t("In danger, call 112.", "खतरा हो तो 112 पर कॉल करें।")}</p>
        </>
      ) : (
        <>
          <h1>{t("This link has ended", "यह लिंक समाप्त हो गया है")}</h1>
          <p className={ui.lead}>
            {t("The visit is over, or it was changed or cancelled.", "विज़िट पूरी हो गई, या बदली या रद्द की गई।")}
          </p>
        </>
      )}
    </>
  );
}
