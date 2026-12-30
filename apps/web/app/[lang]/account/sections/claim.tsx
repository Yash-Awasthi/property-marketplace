"use client";

import { Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import { pick } from "@/lib/text";
import type { SectionProps } from "../section";

/** An owner who does not want to list the property can still prove it, and decide who else may offer it. */
export function Claim({ lang, id }: SectionProps) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  const start = () =>
    run(async () => {
      const made = await api<{ id: string }>(`/properties/${id}/claim`, { method: "POST", body: {} });
      location.assign(`/${lang}/account/offers/${made.id}`);
    });
  const known = error?.code === "ALREADY_LISTED" && (error.extra.offerId as string | undefined);
  return (
    <>
      <h1>{t("Is this your property?", "क्या यह आपकी संपत्ति है?")}</h1>
      <p className={ui.lead}>
        {t(
          "Prove once that you own it. It is free, and you do not have to list it yourself.",
          "एक बार साबित करें कि आप मालिक हैं। यह मुफ़्त है, और आपको इसे खुद सूची में डालने की ज़रूरत नहीं।",
        )}
      </p>
      <ul>
        <li>
          {t(
            "You say which brokers may offer it, and at what price.",
            "आप तय करते हैं कि कौन से ब्रोकर इसे किस कीमत पर दिखा सकते हैं।",
          )}
        </li>
        <li>{t("You take down an offer you did not agree to.", "जिस प्रस्ताव पर आप सहमत नहीं, उसे आप हटाते हैं।")}</li>
        <li>{t("You mark it sold, and every offer closes.", "आप इसे बिका हुआ बताते हैं, और सभी प्रस्ताव बंद हो जाते हैं।")}</li>
      </ul>
      <p>
        {t(
          "You need an identity card and a paper with your name on it: a registered deed, B-1 or a municipal tax receipt. An heir can send the mutation record.",
          "एक पहचान पत्र और आपके नाम का एक कागज़ चाहिए: रजिस्ट्री, बी-1 या नगर निगम की कर रसीद। वारिस नामांतरण का रिकॉर्ड भेज सकते हैं।",
        )}
      </p>
      {known ? (
        <p>
          {t("You already have an offer or a claim for this property.", "इस संपत्ति के लिए आपका प्रस्ताव या दावा पहले से है।")}{" "}
          <a href={`/${lang}/account/offers/${known}`}>{t("Open it", "इसे खोलें")}</a>
        </p>
      ) : (
        <Problem error={error} lang={lang} />
      )}
      <div className={ui.row}>
        <button type="button" className={ui.button} disabled={busy} onClick={start}>
          {t("Yes, it is mine", "हाँ, यह मेरी है")}
        </button>
        <a href={`/${lang}/property/${id}`}>{t("Back to the property", "संपत्ति पर वापस")}</a>
      </div>
    </>
  );
}
