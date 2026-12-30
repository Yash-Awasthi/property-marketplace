/** Our own controls of every video, see components/player.tsx. The events of a video do not rise, so they are caught on the way down. */
const boxOf = (target: EventTarget | null) => (target as Element | null)?.closest?.<HTMLElement>(".own-video");
const parts = (box: HTMLElement) => ({
  video: box.querySelector("video")!,
  slider: box.querySelector<HTMLInputElement>("[data-video=seek]")!,
  clock: box.querySelector("output")!,
});
const said = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

const toggle = (video: HTMLVideoElement) => (video.paused ? video.play().catch(() => {}) : video.pause());
let held: HTMLElement | undefined;

document.addEventListener("click", ({ target }) => {
  const box = boxOf(target);
  if (!box) return;
  const { video } = parts(box);
  const act = (target as Element).closest<HTMLElement>("[data-video]")?.dataset.video;
  if (act === "play" || target === video) void toggle(video);
  else if (act === "sound") video.muted = !video.muted;
  else if (act === "large") {
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (box.requestFullscreen) void box.requestFullscreen();
    // An iPhone lets only the video itself be large.
    else (video as HTMLVideoElement & { webkitEnterFullscreen?: () => void }).webkitEnterFullscreen?.();
  }
});
document.addEventListener("input", ({ target }) => {
  if (!(target instanceof HTMLInputElement) || target.dataset.video !== "seek") return;
  const { video } = parts(boxOf(target)!);
  if (video.duration) video.currentTime = (Number(target.value) / 1000) * video.duration;
});
const state = ({ target }: { target: EventTarget | null }) => {
  const box = boxOf(target);
  if (!box || !(target instanceof HTMLVideoElement)) return;
  const { video, slider, clock } = parts(box);
  delete box.dataset.still;
  if (video.paused && video.currentTime === 0) box.dataset.still = "";
  box.toggleAttribute("data-plays", !video.paused);
  box.toggleAttribute("data-quiet", video.muted);
  const share = video.duration ? video.currentTime / video.duration : 0;
  if (box !== held) slider.value = String(share * 1000);
  slider.style.setProperty("--at", `${share * 100}%`);
  slider.ariaValueText = said(video.currentTime);
  clock.textContent = `${said(video.currentTime)}${video.duration ? ` / ${said(video.duration)}` : ""}`;
};
for (const name of ["play", "pause", "ended", "timeupdate", "volumechange", "loadedmetadata", "seeked"])
  document.addEventListener(name, state, true);
// Some of it may have happened before this file was here.
for (const video of document.querySelectorAll(".own-video video")) state({ target: video });
document.addEventListener("pointerdown", ({ target }) => {
  held = (target as HTMLElement).dataset?.video === "seek" ? (boxOf(target) ?? undefined) : undefined;
});
document.addEventListener("pointerup", () => {
  held = undefined;
});

export {};
