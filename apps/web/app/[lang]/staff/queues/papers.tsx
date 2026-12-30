"use client";

import { useState } from "react";
import { Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";

export const passFailChoices = (t: ReturnType<typeof pick>) => [
  { label: t("Pass", "सही है"), body: { result: "passed" } },
  { label: t("Do not pass", "सही नहीं"), body: { result: "failed" }, danger: true },
];

interface Link {
  url: string;
  /** Pictures of the pages, each with the name of the reader on it. */
  pages?: string[];
}

/** Opens one paper for one stated reason. The server writes both down. */
/** `report`: the number of the report that the paper belongs to. */
/** `refused`: the file was deleted, and the case that waited on it is decided. */
export function Paper({
  lang,
  id,
  report,
  refused,
}: {
  lang: Language;
  id: string | null;
  report?: number;
  refused?: () => void;
}) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  const [link, setLink] = useState<Link | null>(null);
  const [failed, setFailed] = useState(false);
  if (!id) return null;
  const pages = link?.pages ?? [];
  return (
    <div className={pages.length ? ui.stack : ui.row}>
      {pages.map((page, index) => (
        // The page itself says no more than its number: what it shows is for the reviewer to read.
        <img
          key={page}
          src={page}
          alt={t(`Page ${index + 1} of the paper`, `कागज़ का पेज ${index + 1}`)}
          style={{ maxWidth: "100%" }}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ))}
      {failed && (
        <p role="status">
          {t(
            "A page could not be shown. After 5 minutes you must ask to see the paper again.",
            "एक पेज नहीं दिखाया जा सका। 5 मिनट के बाद कागज़ देखने की अनुमति फिर लेनी होती है।",
          )}
        </p>
      )}
      {link && !pages.length && (
        <a href={link.url} target="_blank" rel="noreferrer">
          {t("Open the paper (5 minutes)", "कागज़ खोलें (5 मिनट)")}
        </a>
      )}
      {(!pages.length || failed) && (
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
              setLink(await api<Link>(`/documents/${id}/link`));
              setFailed(false);
            })
          }
        >
          {link ? t("Ask again", "फिर अनुमति लें") : t("Ask to see the paper", "कागज़ देखने की अनुमति लें")}
        </button>
      )}
      {link && !report && <RefuseFile lang={lang} id={id} done={refused} />}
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
function RefuseFile({ lang, id, done }: { lang: Language; id: string; done?: () => void }) {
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
        done={() => {
          setRefused(true);
          done?.();
        }}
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
      <h2>
        {row.kind === "deal"
          ? t("Proof that it was sold or let", "बिकने या किराए पर जाने का सबूत")
          : (row.paperName?.[lang] ?? row.kind.replaceAll("_", " "))}
      </h2>
      <Facts
        rows={[
          [t("Seller", "विक्रेता"), row.seller],
          [t("Address", "पता"), row.typedAddress],
          [t("Khasra", "खसरा"), row.details?.identity?.khasra],
        ]}
      />
      <Paper key={row.documentId} lang={lang} id={row.documentId} refused={done} />
      <Decide
        lang={lang}
        path={`/staff/papers/${row.id}/decision`}
        done={done}
        choices={passFail.map((choice) => ({ ...choice, body: { ...choice.body, documentId: row.documentId } }))}
      />
    </>
  );
}
