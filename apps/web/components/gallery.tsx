"use client";

import dynamic from "next/dynamic";
import { createElement, useEffect, useRef, useState } from "react";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { MediaItem } from "@/lib/types";
import styles from "./viewer.module.css";

const Panorama = dynamic(() => import("./panorama").then((module) => module.Panorama), { ssr: false });

const sizes = (item: MediaItem) => item.variants.map((variant) => `${variant.url} ${variant.width}w`).join(", ");
const biggest = (item: MediaItem) => item.variants.at(-1)!;

function Model({ src, label }: { src: string; label: string }) {
  useEffect(() => {
    import("@google/model-viewer");
  }, []);
  return createElement("model-viewer", {
    src,
    alt: label,
    "camera-controls": true,
    "touch-action": "pan-y",
    style: { width: "100%", height: "min(70vh, 560px)" },
  });
}

/** Photos first. Heavy views load only when somebody opens them. */
export function Gallery({ media, title, lang }: { media: MediaItem[]; title: string; lang: Language }) {
  const t = pick(lang);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState<{ kind: MediaItem["kind"]; index: number } | null>(null);
  const photos = media.filter((item) => item.kind === "photo");
  const extras = (["photo_360", "video", "video_360", "model_3d", "hosted_tour", "floor_plan"] as const).filter(
    (kind) => media.some((item) => item.kind === kind),
  );
  const names = {
    photo: t("Photos", "फ़ोटो"),
    photo_360: t("360 view", "360 व्यू"),
    video: t("Video", "वीडियो"),
    video_360: t("360 video", "360 वीडियो"),
    model_3d: t("3D model", "3D मॉडल"),
    hosted_tour: t("Virtual tour", "वर्चुअल टूर"),
    floor_plan: t("Floor plan", "फ़्लोर प्लान"),
  };
  const show = (kind: MediaItem["kind"], index = 0) => {
    setOpen({ kind, index });
    dialog.current?.showModal();
  };
  const list = open ? media.filter((item) => item.kind === open.kind) : [];
  const current = open ? list[open.index] : undefined;
  const move = (by: number) => setOpen((now) => now && { ...now, index: (now.index + by + list.length) % list.length });
  const describe = (item: MediaItem, index: number) => item.label || `${title}, ${names[item.kind]} ${index + 1}`;
  const mark = (item: MediaItem) =>
    item.altered && <span className={styles.altered}>{t("Edited or staged image", "बदली या सजाई हुई तस्वीर")}</span>;

  return (
    <div className={styles.gallery}>
      <div className={styles.photos} data-count={Math.min(photos.length, 3)}>
        {photos.slice(0, 3).map((item, index) => (
          <button key={item.id} type="button" onClick={() => show("photo", index)}>
            <img
              src={item.variants[0]!.url}
              srcSet={sizes(item)}
              sizes={index ? "(max-width: 700px) 50vw, 380px" : "(max-width: 700px) 100vw, 780px"}
              width={biggest(item).width}
              height={biggest(item).height}
              alt={describe(item, index)}
              fetchPriority={index ? "auto" : "high"}
              loading={index ? "lazy" : "eager"}
            />
            {mark(item)}
          </button>
        ))}
      </div>
      <div className={styles.more}>
        {photos.length > 0 && (
          <button type="button" onClick={() => show("photo")}>
            {t(`All ${photos.length} photos`, `सभी ${photos.length} फ़ोटो`)}
          </button>
        )}
        {extras.map((kind) => (
          <button key={kind} type="button" onClick={() => show(kind)}>
            {names[kind]}
          </button>
        ))}
      </div>

      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-label={open ? names[open.kind] : undefined}
        onClose={() => setOpen(null)}
        onKeyDown={(event) => {
          if (list.length < 2 || open?.kind === "photo_360" || open?.kind === "video_360") return;
          if (event.key === "ArrowRight") move(1);
          if (event.key === "ArrowLeft") move(-1);
        }}
      >
        {open && current && (
          <>
            <div className={styles.head}>
              <strong>
                {names[open.kind]} {list.length > 1 && `${open.index + 1} / ${list.length}`}
              </strong>
              <button type="button" onClick={() => dialog.current?.close()}>
                {t("Close", "बंद करें")}
              </button>
            </div>
            <div className={styles.stage}>
              {(open.kind === "photo" || open.kind === "floor_plan") && (
                <>
                  <img
                    src={biggest(current).url}
                    srcSet={sizes(current)}
                    sizes="100vw"
                    alt={describe(current, open.index)}
                  />
                  {mark(current)}
                </>
              )}
              {open.kind === "video" && (
                // biome-ignore lint/a11y/useMediaCaption: sellers' videos rarely have speech and carry no caption file
                <video key={current.id} src={current.publicKey!} controls playsInline preload="metadata" />
              )}
              {(open.kind === "photo_360" || open.kind === "video_360") && (
                <Panorama
                  lang={lang}
                  video={open.kind === "video_360"}
                  rooms={list.map((item, index) => ({
                    id: item.id,
                    label: describe(item, index),
                    src: item.publicKey ?? biggest(item).url,
                    hotspots: item.hotspots,
                  }))}
                />
              )}
              {open.kind === "model_3d" && <Model src={current.publicKey!} label={describe(current, open.index)} />}
              {open.kind === "hosted_tour" && (
                <iframe
                  key={current.id}
                  src={current.hostedUrl!}
                  title={describe(current, open.index)}
                  allow="fullscreen; xr-spatial-tracking; gyroscope; accelerometer"
                  sandbox="allow-scripts allow-same-origin allow-popups"
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              )}
            </div>
            {list.length > 1 && open.kind !== "photo_360" && open.kind !== "video_360" && (
              <div className={styles.steps}>
                <button type="button" onClick={() => move(-1)}>
                  {t("Previous", "पिछला")}
                </button>
                <button type="button" onClick={() => move(1)}>
                  {t("Next", "अगला")}
                </button>
              </div>
            )}
          </>
        )}
      </dialog>
    </div>
  );
}
