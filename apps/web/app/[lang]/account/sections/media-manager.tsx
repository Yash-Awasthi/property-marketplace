"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Progress, sendBytes, sendPatiently } from "@/components/document-upload";
import { FilePick } from "@/components/file-pick";
import { Badge, Field, Problem, toneOf } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { ApiError, api } from "@/lib/api";
import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, reasonText } from "@/lib/text";
import type { Me, MediaItem, OwnOffer } from "@/lib/types";
import styles from "./media-manager.module.css";

type Item = OwnOffer["media"][number] & { hiddenUntil?: string | null };

interface Job {
  key: string;
  file: File;
  kind: MediaItem["kind"];
  altered: boolean;
  id?: string;
}

interface Sending {
  job: Job;
  started: boolean;
  share: number;
  wait: number;
  error: ApiError | null;
}

/** What can be sent while the server converts files, and what without that. */
function accepted(kind: MediaItem["kind"], convert: boolean): string | undefined {
  if (kind === "model_3d") return ".glb,model/gltf-binary";
  if (kind === "scan_3d") return ".ply,.spz,.splat";
  if (kind === "hosted_tour") return;
  if (kind === "video" || kind === "video_360") return `video/mp4,video/quicktime${convert ? ",video/webm" : ""}`;
  // iPhones turn their own format into JPEG when only these are accepted.
  return `image/jpeg,image/png,image/webp${convert ? ",image/heic,image/heif,.heic,.heif" : ""}`;
}

/** Removed after an order: the server keeps these. */
const KEPT = "removed_by_order";

const amount = (bytes: number) =>
  bytes >= 2 ** 30 ? `${(bytes / 2 ** 30).toFixed(1)} GB` : `${Math.floor(bytes / 2 ** 20)} MB`;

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
  const me = useLoad<Me>("/me");
  const features = useLoad<{ convertMedia?: boolean; scans?: boolean }>("/features");
  const convert = features.data?.convertMedia !== false;
  /** The order on screen while it is saved. */
  const [moved, setMoved] = useState<string[] | null>(null);
  const [said, setSaid] = useState("");
  /** Marks that we set ourselves, learnt when the seller tries to take one off. */
  const [ours, setOurs] = useState<string[]>([]);
  const saving = useRef(false);
  const dragged = useRef<string | null>(null);
  const refocus = useRef<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const names: Record<MediaItem["kind"], string> = {
    photo: t("Photos", "फ़ोटो"),
    video: t("Video", "वीडियो"),
    photo_360: t("360 photo", "360 फ़ोटो"),
    video_360: t("360 video", "360 वीडियो"),
    model_3d: t("3D model (GLB)", "3D मॉडल (GLB)"),
    scan_3d: t("3D scan (PLY, SPZ, SPLAT)", "3D स्कैन (PLY, SPZ, SPLAT)"),
    floor_plan: t("Floor plan", "फ़्लोर प्लान"),
    hosted_tour: t("Tour link", "टूर का लिंक"),
  };

  const all: Item[] = offer.media;
  const shown = all.filter((item) => item.state !== "rejected");
  if (moved) {
    const place = (id: string) => (moved.indexOf(id) + 1 || moved.length + 1) - 1;
    shown.sort((a, b) => place(a.id) - place(b.id));
  }
  const refused = all.filter((item) => item.state === "rejected");
  const photos = shown.filter((item) => item.kind === "photo" || item.kind === "photo_360");

  // biome-ignore lint/correctness/useExhaustiveDependencies: a fresh copy from the server replaces the order on screen
  useEffect(() => {
    if (!saving.current) setMoved(null);
  }, [offer.media]);

  // A moved element can lose the focus, and the keyboard user with it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs after each new order
  useLayoutEffect(() => {
    if (!refocus.current) return;
    list.current?.querySelector<HTMLElement>(`[data-move="${refocus.current}"]`)?.focus();
    refocus.current = null;
  }, [moved]);

  const change = (key: string, part: Partial<Sending>) =>
    setSending((items) => items.map((item) => (item.job.key === key ? { ...item, ...part } : item)));
  const drop = (key: string) => setSending((items) => items.filter((item) => item.job.key !== key));
  const stored = () => {
    reload();
    me.reload();
  };

  const start = (job: Job) => {
    const fresh = { job, started: false, share: 0, wait: 0, error: null };
    setSending((items) =>
      items.some((item) => item.job.key === job.key)
        ? items.map((item) => (item.job.key === job.key ? fresh : item))
        : [...items, fresh],
    );
    const waits = (wait: number) => change(job.key, { wait });
    // One at a time, so a slow connection finishes something.
    queue.current = queue.current.then(async () => {
      change(job.key, { started: true });
      try {
        if (!job.id) {
          const { file, kind, altered } = job;
          const made = await sendPatiently(
            () =>
              api<{ id: string }>(`/offers/${offer.id}/media`, {
                method: "POST",
                body: { kind, bytes: file.size, altered },
              }),
            waits,
          );
          job.id = made.id;
        }
        await sendBytes("media", job.id, job.file, (share) => change(job.key, { share }), waits);
        drop(job.key);
      } catch (problem) {
        // Every fault is kept here, or the files behind this one would never start.
        const message = t("The file could not be sent. Try again.", "फ़ाइल नहीं भेजी जा सकी। फिर कोशिश करें।");
        change(job.key, {
          error: problem instanceof ApiError ? problem : new ApiError(0, { code: "FAILED", message }),
        });
      }
      stored();
    });
  };

  const giveUp = (job: Job) =>
    run(async () => {
      if (job.id) await api(`/media/${job.id}`, { method: "DELETE" });
      drop(job.key);
      stored();
    });

  const remove = (id: string) =>
    run(async () => {
      await api(`/media/${id}`, { method: "DELETE" });
      stored();
    });

  const mark = (id: string, value: boolean) =>
    run(async () => {
      const saved = await api<{ altered: boolean }>(`/media/${id}`, { method: "PATCH", body: { altered: value } });
      if (saved.altered && !value) setOurs((ids) => [...ids, id]);
      reload();
    });

  const move = (id: string, to: number, button?: string) => {
    const ids = shown.map((item) => item.id);
    const from = ids.indexOf(id);
    if (saving.current || from < 0 || to < 0 || to >= ids.length || from === to) return;
    ids.splice(from, 1);
    ids.splice(to, 0, id);
    saving.current = true;
    refocus.current = button ? `${id}:${button}` : null;
    setMoved(ids);
    setSaid(t("Saving the order", "क्रम सहेजा जा रहा है"));
    void run(async () => {
      await api(`/offers/${offer.id}/media/order`, { method: "PUT", body: { ids } });
      return true;
    }).then((saved) => {
      saving.current = false;
      if (!saved) setMoved(null);
      setSaid(
        saved
          ? t(`Moved to place ${to + 1} of ${ids.length}. Saved.`, `${ids.length} में से स्थान ${to + 1} पर रखा। सहेज लिया।`)
          : "",
      );
      reload();
    });
  };

  const stateOf = (item: Item): [badge: string, tone: string, help: string] => {
    if (item.state === "uploading") {
      return [
        t("Uploading", "अपलोड हो रही है"),
        "uploading",
        sending.some((entry) => entry.job.id === item.id)
          ? t("Being sent. See below.", "भेजी जा रही है। नीचे देखें।")
          : t("Not finished. Remove it and send the file again.", "पूरी नहीं हुई। हटाकर फ़ाइल फिर भेजें।"),
      ];
    }
    if (item.state === "checking" && item.rejectedReason === "looked_at") {
      return [
        t("Waiting for a person", "एक व्यक्ति के देखने का इंतज़ार"),
        "pending",
        reasonText(lang, item.rejectedReason) + t(". You need to do nothing.", "। आपको कुछ नहीं करना है।"),
      ];
    }
    if (item.state === "checking" && item.kind.startsWith("video")) {
      return [
        t("Being prepared", "तैयार हो रहा है"),
        "checking",
        t(
          "We are preparing your video. This can take some minutes. You may leave this page.",
          "आपका वीडियो तैयार किया जा रहा है। इसमें कुछ मिनट लग सकते हैं। आप यह पेज छोड़ सकते हैं।",
        ),
      ];
    }
    if (item.state === "checking") {
      return [
        t("Being checked", "जाँच चल रही है"),
        "checking",
        t("This usually takes a few minutes. You may leave this page.", "आम तौर पर कुछ मिनट लगते हैं। आप यह पेज छोड़ सकते हैं।"),
      ];
    }
    if (item.state === "ready") {
      return offer.status === "live"
        ? [t("Public", "सबको दिख रही है"), "ready", ""]
        : [t("Accepted", "स्वीकार"), "ready", t("Public when the offer is public.", "प्रस्ताव सार्वजनिक होने पर दिखेगी।")];
    }
    if (item.rejectedReason === "hidden_by_staff") {
      return [
        t("Hidden", "छिपाई गई"),
        "rejected",
        item.hiddenUntil
          ? t(
              `It can be brought back until ${day(item.hiddenUntil, lang)}.`,
              `इसे ${day(item.hiddenUntil, lang)} तक वापस लाया जा सकता है।`,
            )
          : "",
      ];
    }
    return [
      t("Refused", "स्वीकार नहीं"),
      "rejected",
      item.rejectedReason === KEPT ? "" : t("Remove it and send another file.", "इसे हटाकर दूसरी फ़ाइल भेजें।"),
    ];
  };

  const card = (item: Item, index: number) => {
    const [badge, tone, help] = stateOf(item);
    const inOrder = item.state !== "rejected";
    const movable = inOrder && shown.length > 1;
    const picture = item.state === "ready" ? item.variants[0] : undefined;
    const title = inOrder
      ? t(
          `${names[item.kind]}, file ${index + 1} of ${shown.length}`,
          `${names[item.kind]}, ${shown.length} में से फ़ाइल ${index + 1}`,
        )
      : t(`${names[item.kind]}, refused`, `${names[item.kind]}, स्वीकार नहीं`);
    const step = (button: string, to: number, text: string) => (
      <button
        type="button"
        data-move={`${item.id}:${button}`}
        // Not "disabled", which would drop the focus.
        aria-disabled={busy || to < 0 || to >= shown.length || to === index}
        onClick={() => move(item.id, to, button)}
        className={styles.small}
      >
        {text}
      </button>
    );
    return (
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- its buttons move it without a mouse
      <li
        key={item.id}
        aria-label={title}
        draggable={movable}
        onDragStart={(event) => {
          dragged.current = item.id;
          event.dataTransfer.setData("text/plain", item.id);
        }}
        onDragEnd={() => {
          dragged.current = null;
        }}
        onDragOver={(event) => {
          if (movable && dragged.current) event.preventDefault();
        }}
        onDrop={(event) => {
          if (!movable || !dragged.current) return;
          event.preventDefault();
          move(dragged.current, index);
        }}
      >
        {picture ? (
          <img src={picture.url} alt={item.label ?? title} loading="lazy" />
        ) : (
          <span className={styles.blank}>{names[item.kind]}</span>
        )}
        <div className={ui.row}>
          <Badge tone={toneOf(tone)}>{badge}</Badge>
          {item.altered && <Badge>{t("Edited", "बदली हुई")}</Badge>}
        </div>
        {item.state === "rejected" && item.rejectedReason && (
          <p className={ui.fault}>{reasonText(lang, item.rejectedReason)}</p>
        )}
        {help && <p className={ui.help}>{help}</p>}
        {inOrder && item.state !== "uploading" && accepted(item.kind, convert)?.startsWith("image") && (
          <label className={ui.tick}>
            <input
              type="checkbox"
              checked={item.altered}
              disabled={busy || ours.includes(item.id)}
              onChange={(event) => mark(item.id, event.target.checked)}
            />
            <span>{t("This picture was edited", "यह तस्वीर बदली गई है")}</span>
          </label>
        )}
        {ours.includes(item.id) && (
          <p className={ui.help} role="status">
            {t(
              "Our check found signs of editing, so this mark stays.",
              "हमारी जाँच में बदलाव के निशान मिले, इसलिए यह निशान रहेगा।",
            )}
          </p>
        )}
        <div className={ui.row}>
          {movable && (
            <>
              {step("first", 0, t("Make it first", "सबसे पहले रखें"))}
              {step("earlier", index - 1, t("Move earlier", "पहले करें"))}
              {step("later", index + 1, t("Move later", "बाद में करें"))}
            </>
          )}
          {item.rejectedReason !== KEPT && (
            <button type="button" disabled={busy} onClick={() => remove(item.id)} className={styles.small}>
              {t("Remove", "हटाएँ")}
            </button>
          )}
        </div>
      </li>
    );
  };

  const storage = me.data?.storage;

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
      {storage && (
        <p className={ui.help}>
          {t(
            `Space left: ${amount(Math.max(0, storage.most - storage.bytes))} of ${amount(storage.most)}.`,
            `बची जगह: ${amount(storage.most)} में से ${amount(Math.max(0, storage.most - storage.bytes))}।`,
          )}
        </p>
      )}
      {photos.length > 0 && photos.every((item) => item.altered) && (
        <p className={ui.note}>{reasonText(lang, "only_edited_photos")}</p>
      )}
      {shown.length > 1 && (
        <p className={ui.help}>
          {t(
            "The first photo is shown first. Drag, or use the buttons, to change the order.",
            "पहली फ़ोटो सबसे पहले दिखती है। क्रम बदलने के लिए खींचें या बटन दबाएँ।",
          )}
        </p>
      )}
      <ul ref={list} className={styles.grid}>
        {[...shown.map(card), ...refused.map(card)]}
      </ul>
      <p className={ui.help} role="status">
        {said}
      </p>
      {sending.map(({ job, started, share, wait, error }) => (
        <div key={job.key}>
          {error ? (
            <div className={ui.stack}>
              <p>{job.file.name}</p>
              <Problem error={error} lang={lang} retry={error.code === "FILE_REFUSED" ? undefined : () => start(job)} />
              <button type="button" className={styles.small} disabled={busy} onClick={() => giveUp(job)}>
                {t("Do not send this file", "यह फ़ाइल न भेजें")}
              </button>
            </div>
          ) : started ? (
            <Progress share={share} wait={wait} lang={lang} label={job.file.name} />
          ) : (
            <p className={ui.help}>
              {job.file.name}: {t("waiting for its turn", "अपनी बारी का इंतज़ार")}
            </p>
          )}
        </div>
      ))}
      <div className={ui.two}>
        <Field label={t("Add", "जोड़ें")}>
          {(field) => (
            <select {...field} value={kind} onChange={(event) => setKind(event.target.value as MediaItem["kind"])}>
              {Object.entries(names)
                .filter(([key]) => key !== "scan_3d" || features.data?.scans)
                .map(([key, name]) => (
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
          <Field
            label={t("Choose files", "फ़ाइलें चुनें")}
            help={kind.startsWith("video") ? t("Up to 300 MB each.", "हर एक 300 MB तक।") : undefined}
          >
            {(field) => (
              <FilePick
                lang={lang}
                {...field}
                key={kind}
                multiple
                accept={accepted(kind, convert)}
                onChange={(event) => {
                  for (const file of event.target.files ?? []) {
                    start({ key: crypto.randomUUID(), file, kind, altered });
                  }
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
