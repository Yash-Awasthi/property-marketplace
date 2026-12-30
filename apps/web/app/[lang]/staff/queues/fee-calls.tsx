import { day } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";

/** A seller whose paid days end soon or ended lately. */
export function FeeCallRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  return (
    <>
      <h2>{row.person}</h2>
      <Facts
        rows={[
          [t("Account", "खाता"), row.accountId],
          [t("Listing", "लिस्टिंग"), row.typedAddress],
          [t("Paid until", "भुगतान की आखिरी तारीख"), day(row.paidUntil, lang)],
          [t("Place", "जगह"), row.sponsored ? t("Sponsored", "प्रायोजित") : t("Ordinary", "साधारण")],
        ]}
      />
      <Decide
        lang={lang}
        path={`/staff/fee-calls/${row.id}/called`}
        done={done}
        reasonLabel={t("What the seller said", "विक्रेता ने क्या कहा")}
        choices={[{ label: t("I called", "मैंने फ़ोन किया"), body: {} }]}
      />
    </>
  );
}
