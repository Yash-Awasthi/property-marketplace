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
  const currentThumb = useRef<HTMLButtonElement>(null);
  const gridToggle = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<{ kind: MediaItem["kind"]; index: number; grid?: boolean } | null>(null);
  const [slide, setSlide] = useState(0);
  const photos = media.filter((item) => item.kind === "photo");
  const extras = (["video", "photo_360", "video_360", "model_3d", "hosted_tour", "floor_plan"] as const).filter(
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
  const show = (kind: MediaItem["kind"], index = 0, grid = false) => {
    setOpen({ kind, index, grid });
    dialog.current?.showModal();
  };
  const list = open ? media.filter((item) => item.kind === open.kind) : [];
  const current = open ? list[open.index] : undefined;
  const move = (by: number) => setOpen((now) => now && { ...now, index: (now.index + by + list.length) % list.length });
  const describe = (item: MediaItem, index: number) => item.label || `${title}, ${names[item.kind]} ${index + 1}`;
  const mark = (item: MediaItem) =>
    item.altered && <span className={styles.altered}>{t("Edited or staged image", "बदली या सजाई हुई तस्वीर")}</span>;

  // Switching views removes the focused control, so move focus along with it.
  const grid = open?.grid;
  useEffect(() => {
    if (grid) currentThumb.current?.focus();
    else if (grid === false) gridToggle.current?.focus();
  }, [grid]);

  return (
    <div className={styles.gallery}>
      <div className={styles.cover}>
        {photos.length > 0 && (
          <div
            className={styles.photos}
            data-count={Math.min(photos.length, 5)}
            onScroll={(event) => {
              const strip = event.currentTarget;
              setSlide(Math.round(strip.scrollLeft / strip.clientWidth));
            }}
          >
            {photos.map((item, index) => (
              <button key={item.id} type="button" onClick={() => show("photo", index)}>
                <img
                  src={item.variants[0]!.url}
                  srcSet={sizes(item)}
                  sizes={`(max-width: 719px) 100vw, ${photos.length === 1 ? 1180 : index && photos.length > 2 ? 300 : 600}px`}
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
        )}
        {photos.length > 1 && (
          <>
            <span className={styles.counter} aria-hidden="true">
              {slide + 1} / {photos.length}
            </span>
            <button type="button" className={styles.all} onClick={() => show("photo", 0, true)}>
              {t(`Show all ${photos.length} photos`, `सभी ${photos.length} फ़ोटो देखें`)}
            </button>
          </>
        )}
        {extras.length > 0 && (
          <div className={photos.length ? styles.chips : styles.more}>
            {extras.map((kind) => (
              <button key={kind} type="button" onClick={() => show(kind)}>
                {names[kind]}
              </button>
            ))}
          </div>
        )}
      </div>

      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-label={open ? names[open.kind] : undefined}
        onClose={() => setOpen(null)}
        onKeyDown={(event) => {
          if (open?.grid || list.length < 2 || open?.kind === "photo_360" || open?.kind === "video_360") return;
          // Arrows seek a video and turn a model while either has focus.
          if ((event.target as Element).closest("video, model-viewer")) return;
          if (event.key === "ArrowRight") move(1);
          if (event.key === "ArrowLeft") move(-1);
        }}
      >
        {open && current && (
          <>
            <div className={styles.head}>
              <strong aria-live="polite">
                {names[open.kind]}{" "}
                {list.length > 1 && (open.grid ? `(${list.length})` : `${open.index + 1} / ${list.length}`)}
              </strong>
              <div className={styles.actions}>
                {open.kind === "photo" && list.length > 1 && !open.grid && (
                  <button ref={gridToggle} type="button" onClick={() => setOpen({ ...open, grid: true })}>
                    {t("All photos", "सभी फ़ोटो")}
                  </button>
                )}
                <button type="button" onClick={() => dialog.current?.close()}>
                  {t("Close", "बंद करें")}
                </button>
              </div>
            </div>
            {open.grid ? (
              <ul className={styles.grid}>
                {list.map((item, index) => (
                  <li key={item.id}>
                    <button
                      ref={index === open.index ? currentThumb : undefined}
                      type="button"
                      onClick={() => setOpen({ kind: open.kind, index, grid: false })}
                    >
                      <img
                        src={item.variants[0]!.url}
                        srcSet={sizes(item)}
                        sizes="(max-width: 719px) 50vw, 290px"
                        alt={describe(item, index)}
                        loading="lazy"
                      />
                      {mark(item)}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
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
            )}
            {!open.grid && list.length > 1 && open.kind !== "photo_360" && open.kind !== "video_360" && (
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
