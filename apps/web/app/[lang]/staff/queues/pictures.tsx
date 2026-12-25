"use client";

import { Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { fileKind, photoLabel, pick } from "@/lib/text";
import { Decide } from "../decide";

interface Waits {
  id: string;
  offerId: string;
  kind: string;
  screening: string;
  hostedUrl: string | null;
  label: string | null;
  createdAt: string;
  files: string[];
}

/** Files that a person must look at before they are public. */
export function Pictures({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Waits[] }>("/staff/pictures");
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  return (
    <>
      {data.items.length === 0 && <p>{t("Nothing is waiting here.", "यहाँ कुछ बाकी नहीं है।")}</p>}
      <ul className={ui.items}>
        {data.items.map((item) => (
          <li key={item.id}>
            <h2>{item.label ? photoLabel(lang, item.label) : fileKind(lang, item.kind)}</h2>
            {item.screening === "doubtful" && (
              <p>{t("The automatic check was not sure.", "स्वचालित जाँच पक्की नहीं थी।")}</p>
            )}
            <div className={ui.row}>
              {item.files.map((file) =>
                file.endsWith(".mp4") ? (
                  // biome-ignore lint/a11y/useMediaCaption: a seller's clip of a property has no captions
                  <video key={file} src={file} controls preload="metadata" width={280} />
                ) : file.endsWith(".glb") ? (
                  <a key={file} href={file} download>
                    {t("Download the model", "मॉडल डाउनलोड करें")}
                  </a>
                ) : (
                  <a key={file} href={file} target="_blank" rel="noreferrer">
                    <img src={file} alt={t("File to look at", "देखने की फ़ाइल")} width={140} loading="lazy" />
                  </a>
                ),
              )}
              {item.hostedUrl && (
                <a href={item.hostedUrl} target="_blank" rel="noreferrer">
                  {t("Open the tour", "टूर खोलें")}
                </a>
              )}
            </div>
            <p className={ui.row}>
              <a href={`/${lang}/staff/property/${item.offerId}`}>{t("Open the property", "संपत्ति खोलें")}</a>
              <span className={ui.help}>
                {t("Waiting since", "कब से बाकी")} {dayTime(item.createdAt, lang)}
              </span>
            </p>
            <Decide
              lang={lang}
              path={`/staff/media/${item.id}/look`}
              done={reload}
              reasonLabel={t("Why it is not accepted (only to refuse)", "क्यों स्वीकार नहीं (सिर्फ़ मना करने के लिए)")}
              choices={[
                { label: t("Accept", "स्वीकार करें"), body: { result: "passed" }, noReason: true },
                { label: t("Do not accept", "स्वीकार न करें"), body: { result: "failed" }, danger: true },
              ]}
            />
          </li>
        ))}
      </ul>
    </>
  );
}
