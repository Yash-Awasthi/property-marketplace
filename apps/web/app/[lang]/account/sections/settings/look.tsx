"use client";

import { useEffect, useState } from "react";
import { Choices } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { chooseTheme, chosenTheme, type Theme } from "@/lib/theme";

/** Light or black, for this device alone. */
export function Look({ lang }: { lang: Language }) {
  const t = pick(lang);
  const [theme, setTheme] = useState<Theme | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => setTheme(chosenTheme()), []);
  return (
    <section className={ui.section} id="look">
      <h2>{t("Look", "रूप")}</h2>
      <Choices<Theme>
        label={t("Colours of the site", "साइट के रंग")}
        help={t(
          "Counts on this device only. Black turns the pixels of an AMOLED screen off, which saves battery.",
          "सिर्फ़ इसी डिवाइस पर लागू। काला रंग एमोलेड स्क्रीन के पिक्सेल बंद रखता है, जिससे बैटरी बचती है।",
        )}
        value={theme}
        options={[
          ["light", t("Light", "हल्का")],
          ["black", t("Black", "काला")],
          ["device", t("As the device is set", "जैसा डिवाइस में है")],
        ]}
        onChange={(next) => {
          setFailed(!chooseTheme(next));
          setTheme(chosenTheme());
        }}
      />
      {failed && (
        <p role="alert" className={`${ui.note} ${ui.alarm}`}>
          {t(
            "This browser keeps nothing for the site, so the choice cannot be saved.",
            "यह ब्राउज़र साइट के लिए कुछ सहेजकर नहीं रखता, इसलिए चुनाव सहेजा नहीं जा सका।",
          )}
        </p>
      )}
    </section>
  );
}
