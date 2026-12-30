import type { Language } from "@/lib/site";
import { businessKind, pick } from "@/lib/text";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";

/** A business that wants to advertise, or one whose website is looked at again. */
export function BusinessRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  return (
    <>
      <h2>
        {row.name}
        {row.reported
          ? `, ${t("somebody reported it", "किसी ने शिकायत की है")}`
          : row.state === "approved" && `, ${t("website to look at again", "वेबसाइट फिर देखनी है")}`}
      </h2>
      <Facts
        rows={[
          [t("Kind", "प्रकार"), businessKind(lang, row.category)],
          [t("Person", "व्यक्ति"), `${row.person}, ${row.accountId}`],
          [t("What they offer", "क्या देते हैं"), row.about],
          [
            t("Website", "वेबसाइट"),
            row.website && (
              <a href={row.website} target="_blank" rel="noreferrer noopener">
                {row.website}
              </a>
            ),
          ],
          [t("Public phone", "सार्वजनिक फ़ोन"), row.phone],
          [t("Place", "जगह"), row.latitude && `${row.latitude}, ${row.longitude}`],
        ]}
      />
      <p>
        {t(
          "Refuse anyone who offers property or finds buyers, lawyers, loans, alcohol, tobacco, gambling and medicine.",
          "संपत्ति बेचने या खरीदार ढूँढने वाले, वकील, कर्ज़, शराब, तंबाकू, जुआ और दवाओं को मना करें।",
        )}
      </p>
      <Decide
        lang={lang}
        path={`/staff/businesses/${row.id}/decision`}
        done={done}
        choices={[
          { label: t("Approve", "मंज़ूर करें"), body: { approve: true, seen: row.since } },
          { label: t("Refuse", "मना करें"), body: { approve: false, seen: row.since }, danger: true },
        ]}
      />
    </>
  );
}
