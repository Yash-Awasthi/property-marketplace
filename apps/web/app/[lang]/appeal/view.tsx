import type { ReactNode } from "react";
import ui from "@/components/ui.module.css";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";

export function AppealView({ lang, panel }: { lang: Language; panel?: ReactNode }) {
  const t = pick(lang);
  return (
    <>
      <h1>{t("Appeal", "अपील")}</h1>
      <p className={ui.lead}>
        {t(
          "A person who did not make the decision reads your appeal.",
          "आपकी अपील वह व्यक्ति पढ़ता है जिसने फ़ैसला नहीं लिया था।",
        )}
      </p>
      {panel}
    </>
  );
}
