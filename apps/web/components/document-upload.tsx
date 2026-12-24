"use client";

import { useState } from "react";
import { api, upload } from "@/lib/api";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import { Field, Problem } from "./forms";
import ui from "./ui.module.css";
import { useAction } from "./use";

/** Sends one private paper and hands its id to the caller. */
export function DocumentUpload({
  lang,
  kind,
  label,
  help,
  onUploaded,
}: {
  lang: Language;
  kind: string;
  label: string;
  help?: string;
  onUploaded: (documentId: string, file: File) => Promise<unknown>;
}) {
  const t = pick(lang);
  const [share, setShare] = useState<number | null>(null);
  const { busy, error, run } = useAction();
  const send = (file: File) =>
    run(async () => {
      try {
        const { id } = await api<{ id: string }>("/documents", { method: "POST", body: { kind, bytes: file.size } });
        await upload("document", id, file, setShare);
        await onUploaded(id, file);
      } finally {
        setShare(null);
      }
    });
  return (
    <div className={ui.stack}>
      <Field
        label={label}
        help={`${help ? `${help} ` : ""}${t("PDF or photo, up to 20 MB.", "PDF या फ़ोटो, 20 MB तक।")}`}
      >
        {(field) => (
          <input
            {...field}
            className={ui.input}
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) send(file);
            }}
          />
        )}
      </Field>
      {share !== null && <Progress share={share} label={t("Sending the file", "फ़ाइल भेजी जा रही है")} />}
      <Problem error={error} lang={lang} />
    </div>
  );
}

export function Progress({ share, label }: { share: number; label: string }) {
  const percent = Math.round(share * 100);
  return (
    <div>
      <p>
        {label} {percent}%
      </p>
      <div
        className={ui.bar}
        role="progressbar"
        aria-label={label}
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <span style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
