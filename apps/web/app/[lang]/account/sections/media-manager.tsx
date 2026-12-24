"use client";

import { useRef, useState } from "react";
import { Progress } from "@/components/document-upload";
import { Badge, Field, Problem, toneOf } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { ApiError, api, upload } from "@/lib/api";
import type { Language } from "@/lib/site";
import { pick, reasonText, statusName } from "@/lib/text";
import type { MediaItem, OwnOffer } from "@/lib/types";
import styles from "./media-manager.module.css";

interface Sending {
  key: string;
  name: string;
  share: number;
  error: ApiError | null;
}

const ACCEPT: Partial<Record<MediaItem["kind"], string>> = {
  // iPhones turn their own format into JPEG when only these are accepted.
  photo: "image/jpeg,image/png,image/webp",
  photo_360: "image/jpeg,image/png,image/webp",
  floor_plan: "image/jpeg,image/png,image/webp",
  video: "video/mp4,video/quicktime",
  video_360: "video/mp4,video/quicktime",
  model_3d: ".glb,model/gltf-binary",
};

export function MediaManager({
  lang,
  offer,
  reload,
  land,
}: {
  lang: Language;
  offer: OwnOffer;
  reload: () => void;
  land: boolean;
}) {
  const t = pick(lang);
  const [kind, setKind] = useState<MediaItem["kind"]>("photo");
  const [altered, setAltered] = useState(false);
  const [link, setLink] = useState("");
  const [sending, setSending] = useState<Sending[]>([]);
  const queue = useRef(Promise.resolve());
  const { busy, error, run } = useAction();
  const names: Record<MediaItem["kind"], string> = {
    photo: t("Photos", "फ़ोटो"),
    video: t("Video", "वीडियो"),
    photo_360: t("360 photo", "360 फ़ोटो"),
    video_360: t("360 video", "360 वीडियो"),
    model_3d: t("3D model (GLB)", "3D मॉडल (GLB)"),
    floor_plan: t("Floor plan", "फ़्लोर प्लान"),
    hosted_tour: t("Tour link", "टूर का लिंक"),
  };

  const send = (files: FileList) => {
    for (const file of files) {
      const key = crypto.randomUUID();
      const change = (part: Partial<Sending>) =>
        setSending((all) => all.map((item) => (item.key === key ? { ...item, ...part } : item)));
      setSending((all) => [...all, { key, name: file.name, share: 0, error: null }]);
      // One at a time, so a slow connection finishes something.
      queue.current = queue.current.then(async () => {
        try {
          const { id } = await api<{ id: string }>(`/offers/${offer.id}/media`, {
            method: "POST",
            body: { kind, bytes: file.size, altered },
          });
          await upload("media", id, file, (share) => change({ share }));
          setSending((all) => all.filter((item) => item.key !== key));
        } catch (problem) {
          if (!(problem instanceof ApiError)) throw problem;
          change({ error: problem });
        }
        reload();
      });
    }
  };

  const act = (id: string, method: "PATCH" | "DELETE", body?: object) =>
    run(async () => {
      await api(`/media/${id}`, { method, body });
      reload();
    });

  const makeFirst = (id: string) =>
    run(async () => {
      for (const item of offer.media) {
        if (item.position === 0) await api(`/media/${item.id}`, { method: "PATCH", body: { position: 1 } });
      }
      await api(`/media/${id}`, { method: "PATCH", body: { position: 0 } });
      reload();
    });

  return (
    <div className={ui.stack}>
      <p className={ui.help}>
        {land
          ? t(
              "At least 1 photo of the land. More kinds help buyers trust it.",
              "ज़मीन की कम से कम 1 फ़ोटो। और चीज़ें भरोसा बढ़ाती हैं।",
            )
          : t("At least 3 photos. More kinds help buyers trust it.", "कम से कम 3 फ़ोटो। और चीज़ें भरोसा बढ़ाती हैं।")}{" "}
        {t(
          "We remove the hidden position from every public copy.",
          "हर सार्वजनिक प्रति से छिपी हुई जगह की जानकारी हटा दी जाती है।",
        )}
      </p>
      <ul className={styles.grid}>
        {offer.media.map((item, index) => (
          <li key={item.id}>
            {item.variants.length > 0 ? (
              <img src={item.variants[0]!.url} alt={item.label ?? `${names[item.kind]} ${index + 1}`} loading="lazy" />
            ) : (
              <span className={styles.blank}>{names[item.kind]}</span>
            )}
            <div className={ui.row}>
              <Badge tone={toneOf(item.state)}>
                {item.state === "checking" ? t("Being prepared", "तैयार हो रही है") : statusName(lang, item.state)}
              </Badge>
              {item.altered && <Badge>{t("Edited", "बदली हुई")}</Badge>}
            </div>
            {item.rejectedReason && <p className={ui.fault}>{reasonText(lang, item.rejectedReason)}</p>}
            {item.state === "uploading" && (
              <p className={ui.help}>
                {t("Not finished. Remove it and send the file again.", "पूरी नहीं हुई। हटाकर फ़ाइल फिर भेजें।")}
              </p>
            )}
            <div className={ui.row}>
              {index > 0 && item.state === "ready" && (
                <button type="button" disabled={busy} onClick={() => makeFirst(item.id)} className={styles.small}>
                  {t("Make it first", "सबसे पहले रखें")}
                </button>
              )}
              <button type="button" disabled={busy} onClick={() => act(item.id, "DELETE")} className={styles.small}>
                {t("Remove", "हटाएँ")}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {sending.map((item) => (
        <div key={item.key}>
          {item.error ? <Problem error={item.error} lang={lang} /> : <Progress share={item.share} label={item.name} />}
        </div>
      ))}
      <div className={ui.two}>
        <Field label={t("Add", "जोड़ें")}>
          {(field) => (
            <select {...field} value={kind} onChange={(event) => setKind(event.target.value as MediaItem["kind"])}>
              {Object.entries(names).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </Field>
        {kind === "hosted_tour" ? (
          <Field label={t("Link from Matterport, Kuula or YouTube", "Matterport, Kuula या YouTube का लिंक")}>
            {(field) => (
              <input
                {...field}
                className={ui.input}
                type="url"
                value={link}
                onChange={(event) => setLink(event.target.value)}
              />
            )}
          </Field>
        ) : (
          <Field label={t("Choose files", "फ़ाइलें चुनें")}>
            {(field) => (
              <input
                {...field}
                key={kind}
                className={ui.input}
                type="file"
                multiple
                accept={ACCEPT[kind]}
                onChange={(event) => {
                  if (event.target.files?.length) send(event.target.files);
                  event.target.value = "";
                }}
              />
            )}
          </Field>
        )}
      </div>
      {kind === "hosted_tour" ? (
        <button
          type="button"
          className={`${ui.button} ${ui.quiet}`}
          disabled={busy || !link}
          onClick={() =>
            run(async () => {
              await api(`/offers/${offer.id}/media`, { method: "POST", body: { kind, link } });
              setLink("");
              reload();
            })
          }
        >
          {t("Add the tour", "टूर जोड़ें")}
        </button>
      ) : (
        <label className={ui.tick}>
          <input type="checkbox" checked={altered} onChange={(event) => setAltered(event.target.checked)} />
          <span>
            {t(
              "These were edited, furnished by computer or generated. We label them.",
              "ये बदली गई, कंप्यूटर से सजाई गई या बनाई गई हैं। हम इन पर लिख देंगे।",
            )}
          </span>
        </label>
      )}
      <Problem error={error} lang={lang} />
    </div>
  );
}
