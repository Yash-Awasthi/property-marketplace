"use client";

import {
  type CSSProperties,
  createElement,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import dynamic from "@/lib/dynamic";
import { photoLabel } from "@/lib/names";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { MediaItem } from "@/lib/types";
import { Icon } from "./icon";
import type { IconName } from "./icon-names";
import { Player } from "./player";
import styles from "./viewer.module.css";

const Panorama = dynamic(() => import("./panorama").then((module) => module.Panorama), { ssr: false });

const ScanViewer = dynamic(() => import("./scan-viewer").then((module) => module.ScanViewer), { ssr: false });

const sizes = (item: MediaItem) => item.variants.map((variant) => `${variant.url} ${variant.width}w`).join(", ");
const biggest = (item: MediaItem) => item.variants.at(-1)!;
/** The small copy, which the card has often fetched already, stands in until the large one is there. */
const standIn = ({ variants }: MediaItem): CSSProperties | undefined =>
  variants.length > 1
    ? { backgroundImage: `url("${variants[0]!.url}")`, backgroundSize: "cover", backgroundPosition: "center" }
    : undefined;

/** A loading sign until the view reports that it is there, and words if it never will be. */
function Waiting({ lang, children }: { lang: Language; children: (done: () => void, fail: () => void) => ReactNode }) {
  const t = pick(lang);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const ready = useCallback(() => setState("ready"), []);
  const fail = useCallback(() => setState("failed"), []);
  if (state === "failed") {
    return (
      <p role="alert" className={styles.missing}>
        {t("This could not be loaded. Close this and try again.", "यह लोड नहीं हो सका। इसे बंद करके फिर कोशिश करें।")}
      </p>
    );
  }
  return (
    <>
      {children(ready, fail)}
      {state === "loading" && (
        <p role="status" className={styles.wait}>
          {t("Loading…", "लोड हो रहा है…")}
        </p>
      )}
    </>
  );
}

function Model({ src, label, done, fail }: { src: string; label: string; done: () => void; fail: () => void }) {
  const model = useRef<HTMLElement>(null);
  useEffect(() => {
    import("@google/model-viewer").catch(fail);
  }, [fail]);
  useEffect(() => {
    const element = model.current!;
    element.addEventListener("load", done);
    element.addEventListener("error", fail);
    return () => {
      element.removeEventListener("load", done);
      element.removeEventListener("error", fail);
    };
  }, [done, fail]);
  return createElement("model-viewer", {
    ref: model,
    src,
    alt: label,
    "camera-controls": true,
    "touch-action": "pan-y",
    style: { width: "100%", height: "min(78dvh, 760px)" },
  });
}

/** A converted video has a still picture and a smaller copy; an older one is only itself. */
function Video({ lang, item, done, fail }: { lang: Language; item: MediaItem; done: () => void; fail: () => void }) {
  const still = item.variants.find((copy) => copy.url.endsWith(".webp"))?.url;
  const small = item.variants.find((copy) => copy.url.endsWith(".mp4"))?.url;
  // Read once when the video is opened. Only some browsers say how fast the line is.
  const [slow] = useState(() => {
    const line = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    return !!line && (!!line.saveData || /2g|3g/.test(line.effectiveType ?? ""));
  });
  return (
    <Player lang={lang} preload="metadata" poster={still} onLoadedMetadata={done}>
      {small && <source src={small} type="video/mp4" media={slow ? undefined : "(max-width: 719px)"} />}
      {/* The last source reports that none could be played. */}
      <source src={item.publicKey!} type="video/mp4" onError={fail} />
    </Player>
  );
}

/** A photo and a button first: a scan can be 30 MB, and not everybody has a free line. */
function Scan({ lang, item, still, label }: { lang: Language; item: MediaItem; still?: MediaItem; label: string }) {
  const t = pick(lang);
  const [on, setOn] = useState(false);
  if (on) {
    return (
      <Waiting lang={lang}>
        {(done, fail) => <ScanViewer lang={lang} src={item.publicKey!} label={label} done={done} fail={fail} />}
      </Waiting>
    );
  }
  return (
    <div className={styles.scan}>
      {still && <img src={still.variants[0]!.url} alt="" />}
      <button type="button" onClick={() => setOn(true)}>
        <Icon name="cube" />
        {t("Open the 3D scan (10 to 30 MB)", "3D स्कैन खोलें (10 से 30 MB)")}
      </button>
    </div>
  );
}

const ICONS: Record<MediaItem["kind"], IconName> = {
  photo: "images",
  photo_360: "panorama",
  video: "video-camera",
  video_360: "panorama",
  model_3d: "cube",
  scan_3d: "cube",
  hosted_tour: "door",
  floor_plan: "blueprint",
};

/** A finger that moved less than this meant a tap. */
const TAP = 8;

/** Photos first. Heavy views load only when somebody opens them. */
export function Gallery({ media, title, lang }: { media: MediaItem[]; title: string; lang: Language }) {
  const t = pick(lang);
  const dialog = useRef<HTMLDialogElement>(null);
  const currentThumb = useRef<HTMLButtonElement>(null);
  const gridToggle = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<{ kind: MediaItem["kind"]; index: number; grid?: boolean } | null>(null);
  const [slide, setSlide] = useState(0);
  const cover = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; at: number; moved: number } | null>(null);
  /** The photo follows the finger, and the last flick decides which one stays. */
  const release = () => {
    const now = drag.current;
    const box = cover.current;
    if (!now || !box) return;
    const speed = now.moved / Math.max(1, performance.now() - now.at);
    const far = Math.abs(now.moved) > box.clientWidth * 0.32 || Math.abs(speed) > 0.35;
    if (far && Math.abs(now.moved) > TAP)
      setSlide((at) => Math.max(0, Math.min(photos.length - 1, at + (now.moved < 0 ? 1 : -1))));
    delete box.dataset.held;
    box.style.removeProperty("--drag");
  };
  const heading = useId();
  const photos = media.filter((item) => item.kind === "photo");
  const extras = (
    ["video", "photo_360", "video_360", "scan_3d", "model_3d", "hosted_tour", "floor_plan"] as const
  ).filter((kind) => media.some((item) => item.kind === kind));
  const names = {
    photo: t("Photos", "फ़ोटो"),
    photo_360: t("360 view", "360 व्यू"),
    video: t("Video", "वीडियो"),
    video_360: t("360 video", "360 वीडियो"),
    model_3d: t("3D model", "3D मॉडल"),
    scan_3d: t("3D scan", "3D स्कैन"),
    hosted_tour: t("Virtual tour", "वर्चुअल टूर"),
    floor_plan: t("Floor plan", "फ़्लोर प्लान"),
  };
  const show = (kind: MediaItem["kind"], index = 0, grid = false) => setOpen({ kind, index, grid });
  const list = open ? media.filter((item) => item.kind === open.kind) : [];
  const current = open ? list[open.index] : undefined;
  const move = (by: number) => setOpen((now) => now && { ...now, index: (now.index + by + list.length) % list.length });
  const describe = (item: MediaItem, index: number) =>
    (item.label && photoLabel(lang, item.label)) || `${title}, ${names[item.kind]} ${index + 1}`;
  const mark = (item: MediaItem) =>
    (item.inDoubt || item.altered) && (
      <span className={styles.altered}>
        {item.inDoubt
          ? t("Reported, being checked", "शिकायत हुई, जाँच चल रही है")
          : t("Edited or staged image", "बदली या सजाई हुई तस्वीर")}
      </span>
    );

  // Opened only once its content is there, so that it is announced by name.
  useLayoutEffect(() => {
    if (open && !dialog.current!.open) dialog.current!.showModal();
  }, [open]);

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
            ref={cover}
            className={styles.photos}
            data-hero=""
            data-count={Math.min(photos.length, 5)}
            style={{ "--at": slide } as React.CSSProperties}
            onPointerDown={(event) => {
              drag.current = { x: event.clientX, at: performance.now(), moved: 0 };
            }}
            onPointerMove={(event) => {
              const now = drag.current;
              if (!now || event.pointerType === "mouse") return;
              now.moved = event.clientX - now.x;
              if (Math.abs(now.moved) <= TAP) return;
              const end = (slide === 0 && now.moved > 0) || (slide === photos.length - 1 && now.moved < 0);
              event.currentTarget.dataset.held = "";
              event.currentTarget.style.setProperty("--drag", `${end ? now.moved / 4 : now.moved}px`);
            }}
            onPointerUp={release}
            onPointerCancel={release}
            onClickCapture={(event) => {
              if (Math.abs(drag.current?.moved ?? 0) > TAP) event.stopPropagation();
              drag.current = null;
            }}
          >
            {photos.map((item, index) => (
              <button
                key={item.id}
                type="button"
                data-on={index === slide ? "" : undefined}
                style={index ? undefined : standIn(item)}
                onClick={() => show("photo", index)}
              >
                <img
                  src={item.variants[0]!.url}
                  srcSet={sizes(item)}
                  // Beyond two and a half points for each pixel the eye sees no more, but the line has to carry it.
                  sizes={`(max-width: 719px) and (min-resolution: 2.6dppx) 68vw, (max-width: 719px) 100vw, ${photos.length === 1 ? 1248 : index && photos.length > 2 ? 330 : 640}px`}
                  width={biggest(item).width}
                  height={biggest(item).height}
                  alt={describe(item, index)}
                  fetchPriority={index ? "auto" : "high"}
                  loading={index ? "lazy" : "eager"}
                  draggable={false}
                />
                {mark(item)}
              </button>
            ))}
          </div>
        )}
        {photos.length > 1 && (
          <>
            <div className={styles.turn}>
              <button
                type="button"
                aria-label={t("Previous photo", "पिछली फ़ोटो")}
                data-step="-1"
                disabled={slide === 0}
                onClick={() => setSlide(slide - 1)}
              >
                <Icon name="caret-left" />
              </button>
              <span>
                {slide + 1} / {photos.length}
              </span>
              <button
                type="button"
                aria-label={t("Next photo", "अगली फ़ोटो")}
                data-step="1"
                disabled={slide === photos.length - 1}
                onClick={() => setSlide(slide + 1)}
              >
                <Icon name="caret-right" />
              </button>
            </div>
            <button type="button" className={styles.all} onClick={() => show("photo", 0, true)}>
              <Icon name="images" />
              {t(`Show all ${photos.length} photos`, `सभी ${photos.length} फ़ोटो देखें`)}
            </button>
          </>
        )}
        {extras.length > 0 && (
          <div className={photos.length ? styles.chips : styles.more}>
            {extras.map((kind) => (
              <button key={kind} type="button" onClick={() => show(kind)}>
                <Icon name={ICONS[kind]} />
                {names[kind]}
              </button>
            ))}
          </div>
        )}
      </div>

      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-labelledby={open ? heading : undefined}
        onClose={() => setOpen(null)}
        onKeyDown={(event) => {
          if (open?.grid || list.length < 2 || open?.kind === "photo_360" || open?.kind === "video_360") return;
          // Arrows seek a video and turn a model while either has focus.
          if ((event.target as Element).closest("video, model-viewer, canvas")) return;
          if (event.key === "ArrowRight") move(1);
          if (event.key === "ArrowLeft") move(-1);
        }}
      >
        {open && current && (
          <>
            <div className={styles.head}>
              <strong id={heading} aria-live="polite" aria-atomic="true">
                {names[open.kind]} {/* A 360 view has its own list of rooms and says its own position. */}
                {list.length > 1 &&
                  open.kind !== "photo_360" &&
                  open.kind !== "video_360" &&
                  (open.grid
                    ? `(${list.length})`
                    : t(`${open.index + 1} of ${list.length}`, `${list.length} में से ${open.index + 1}`))}
              </strong>
              <div className={styles.actions}>
                {/* A 360 view changes rooms by itself, so with several of them it is not known which one is on screen. */}
                {!open.grid && (list.length === 1 || (open.kind !== "photo_360" && open.kind !== "video_360")) && (
                  <a href={`/${lang}/report?type=media&id=${current.id}`}>{t("Report", "शिकायत")}</a>
                )}
                {open.kind === "photo" && list.length > 1 && !open.grid && (
                  <button ref={gridToggle} type="button" onClick={() => setOpen({ ...open, grid: true })}>
                    <Icon name="images" />
                    {t("All photos", "सभी फ़ोटो")}
                  </button>
                )}
                <button type="button" onClick={() => dialog.current?.close()}>
                  <Icon name="x" />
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
                  <Waiting key={current.id} lang={lang}>
                    {(done, fail) => (
                      <>
                        <img
                          src={biggest(current).url}
                          srcSet={sizes(current)}
                          sizes="100vw"
                          alt={describe(current, open.index)}
                          onLoad={done}
                          onError={fail}
                        />
                        {mark(current)}
                      </>
                    )}
                  </Waiting>
                )}
                {open.kind === "video" && (
                  <Waiting key={current.id} lang={lang}>
                    {(done, fail) => <Video lang={lang} item={current} done={done} fail={fail} />}
                  </Waiting>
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
                {open.kind === "scan_3d" && (
                  <Scan
                    key={current.id}
                    lang={lang}
                    item={current}
                    still={photos[0]}
                    label={describe(current, open.index)}
                  />
                )}
                {open.kind === "model_3d" && (
                  <Waiting key={current.id} lang={lang}>
                    {(done, fail) => (
                      <Model src={current.publicKey!} label={describe(current, open.index)} done={done} fail={fail} />
                    )}
                  </Waiting>
                )}
                {open.kind === "hosted_tour" && (
                  <Waiting key={current.id} lang={lang}>
                    {(done) => (
                      <iframe
                        src={current.hostedUrl!}
                        title={describe(current, open.index)}
                        allow="fullscreen; xr-spatial-tracking; gyroscope; accelerometer"
                        sandbox="allow-scripts allow-same-origin allow-popups"
                        referrerPolicy="strict-origin-when-cross-origin"
                        onLoad={done}
                      />
                    )}
                  </Waiting>
                )}
              </div>
            )}
            {!open.grid && list.length > 1 && open.kind !== "photo_360" && open.kind !== "video_360" && (
              <div className={styles.steps}>
                <button type="button" onClick={() => move(-1)}>
                  <Icon name="arrow-left" />
                  {t("Previous", "पिछला")}
                </button>
                <button type="button" onClick={() => move(1)}>
                  {t("Next", "अगला")}
                  <Icon name="arrow-right" />
                </button>
              </div>
            )}
          </>
        )}
      </dialog>
    </div>
  );
}
