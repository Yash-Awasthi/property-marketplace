import ui from "@/components/ui.module.css";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";

/** Says when a price or status changed while the page is open. src/property.ts brings the words out. */
export function LiveNote({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  return (
    <div role="status" data-live-note={id}>
      <template>
        <p className={ui.note}>
          {t("A price or status changed just now.", "अभी-अभी कीमत या स्थिति बदली है।")}{" "}
          <button type="button" className={`${ui.button} ${ui.quiet}`}>
            {t("Show the new page", "नया पेज दिखाएँ")}
          </button>
        </p>
      </template>
    </div>
  );
}
