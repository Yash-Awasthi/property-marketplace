import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";

export function FeedbackRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  return (
    <>
      <h2>{t(`${row.rating} of 5`, `5 में से ${row.rating}`)}</h2>
      <p style={{ whiteSpace: "pre-wrap" }}>{row.body || t("No words.", "कुछ नहीं लिखा।")}</p>
      <Facts
        rows={[
          [t("Page", "पेज"), row.page && <a href={row.page}>{row.page}</a>],
          [t("Person", "व्यक्ति"), row.person && `${row.person}, ${row.accountId}`],
        ]}
      />
      <Decide
        lang={lang}
        path={`/staff/feedback/${row.id}/decision`}
        done={done}
        reasonLabel={t("Note", "टिप्पणी")}
        choices={[
          { label: t("Planned", "योजना में"), body: { state: "planned" } },
          { label: t("Done", "हो गया"), body: { state: "done" } },
          { label: t("Nothing to do", "कुछ नहीं करना"), body: { state: "closed" } },
        ]}
      />
    </>
  );
}
