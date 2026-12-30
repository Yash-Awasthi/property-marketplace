import ui from "@/components/ui.module.css";
import type { Language } from "@/lib/site";
import { heldFor, pick } from "@/lib/text";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";

/** A message that was kept back, or a sample of one that the program was unsure about. */
export function HeldRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const sample = row.state === "sample";
  return (
    <>
      <h2>{sample ? t("Was this message fine?", "क्या यह संदेश ठीक था?") : t("Message kept back", "रोका गया संदेश")}</h2>
      <blockquote style={{ whiteSpace: "pre-wrap" }}>{row.body}</blockquote>
      <Facts
        rows={[
          [t("From", "किससे"), `${row.name}, ${row.accountId}`],
          [t("Why", "क्यों"), heldFor(lang, row.reason)],
          [t("Rightly kept back before", "पहले सही रोके गए"), String(row.confirmed)],
        ]}
      />
      <p className={ui.help}>
        {t(
          "Prices, areas, khasra numbers, PIN codes and times are fine. Contacts, links and property not listed here are not.",
          "कीमत, क्षेत्रफल, खसरा नंबर, पिन कोड और समय ठीक हैं। संपर्क, लिंक और यहाँ न डाली गई संपत्ति ठीक नहीं।",
        )}
      </p>
      <Decide
        lang={lang}
        path={`/staff/held-messages/${row.id}/decision`}
        done={done}
        choices={[
          { label: sample ? t("It was fine", "ठीक था") : t("Deliver it", "पहुँचाएँ"), body: { release: true } },
          {
            label: sample
              ? t("It was a contact or outside deal", "संपर्क या बाहर का सौदा था")
              : t("Keep it back", "रोके रखें"),
            body: { release: false },
          },
        ]}
      />
    </>
  );
}
