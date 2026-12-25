"use client";

import { useState } from "react";
import { Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";

export const passFailChoices = (t: ReturnType<typeof pick>) => [
  { label: t("Pass", "सही है"), body: { result: "passed" } },
  { label: t("Do not pass", "सही नहीं"), body: { result: "failed" }, danger: true },
];

/** Opens one paper for one stated reason. The server writes both down. */
/** `report`: the number of the report that the paper belongs to. */
export function Paper({ lang, id, report }: { lang: Language; id: string | null; report?: number }) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  const [url, setUrl] = useState<string | null>(null);
  if (!id) return null;
  return (
    <div className={ui.row}>
      {url ? (
        <a href={url} target="_blank" rel="noreferrer">
          {t("Open the paper (5 minutes)", "कागज़ खोलें (5 मिनट)")}
        </a>
      ) : (
        <button
          type="button"
          className={`${ui.button} ${ui.quiet}`}
          disabled={busy}
          onClick={() =>
            run(async () => {
              await api("/staff/access", {
                method: "POST",
                body: {
                  subjectType: "document",
                  subjectId: id,
                  reason: report ? `Report ${report}` : "Review of this waiting check",
                  ...(report && { complaint: report }),
                },
              });
              setUrl((await api<{ url: string }>(`/documents/${id}/link`)).url);
            })
          }
        >
          {t("Ask to see the paper", "कागज़ देखने की अनुमति लें")}
        </button>
      )}
      {url && !report && <RefuseFile lang={lang} id={id} />}
      {error?.code === "NOT_FOUND" ? (
        <p role="status">
          {t(
            "The paper is still being prepared. Try again in a moment.",
            "कागज़ अभी तैयार हो रहा है। थोड़ी देर में फिर कोशिश करें।",
          )}
        </p>
      ) : (
        <Problem error={error} lang={lang} />
      )}
    </div>
  );
}

/** For a file that must not be kept, for example one that shows a full identity number. */
function RefuseFile({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const [refused, setRefused] = useState(false);
  if (refused) return <p role="status">{t("The file was refused and deleted.", "फ़ाइल अस्वीकार करके मिटा दी गई।")}</p>;
  return (
    <details>
      <summary>{t("This file cannot be accepted", "यह फ़ाइल स्वीकार नहीं हो सकती")}</summary>
      <p className={ui.help}>
        {t(
          "The file is deleted and every check that waits on it fails. This cannot be undone.",
          "फ़ाइल मिटा दी जाती है और इस पर रुकी हर जाँच विफल हो जाती है। इसे वापस नहीं किया जा सकता।",
        )}
      </p>
      <Decide
        lang={lang}
        path={`/staff/documents/${id}/refuse`}
        done={() => setRefused(true)}
        reasonLabel={t("Why the file cannot be accepted", "फ़ाइल क्यों स्वीकार नहीं")}
        choices={[{ label: t("Delete the file", "फ़ाइल मिटाएँ"), body: {}, danger: true }]}
      />
    </details>
  );
}

export function PaperRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const passFail = passFailChoices(t);
  return (
    <>
      <h2>{row.paperName?.[lang] ?? row.kind.replaceAll("_", " ")}</h2>
      <Facts
        rows={[
          [t("Seller", "विक्रेता"), row.seller],
          [t("Address", "पता"), row.typedAddress],
          [t("Khasra", "खसरा"), row.details?.identity?.khasra],
        ]}
      />
      <Paper key={row.documentId} lang={lang} id={row.documentId} />
      <Decide
        lang={lang}
        path={`/staff/papers/${row.id}/decision`}
        done={done}
        choices={passFail.map((choice) => ({ ...choice, body: { ...choice.body, documentId: row.documentId } }))}
      />
    </>
  );
}
