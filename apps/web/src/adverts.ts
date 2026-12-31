const post = async <T>(advert: HTMLElement, what: "seen" | "click") => {
  const { api } = await import("@/lib/api");
  const { advert: id, token } = advert.dataset;
  return api<T>(`/adverts/${id}/${what}`, { method: "POST", body: { token } });
};

/** An advert counts after half of it was in view for a second. One that waits for its turn is not in view. */
for (const advert of document.querySelectorAll<HTMLElement>("[data-advert]")) {
  let timer: ReturnType<typeof setTimeout>;
  const watch = new IntersectionObserver(
    ([entry]) => {
      clearTimeout(timer);
      if (!entry?.isIntersecting) return;
      timer = setTimeout(() => {
        if (document.visibilityState !== "visible") return;
        watch.disconnect();
        post(advert, "seen").catch(() => {});
      }, 1000);
    },
    { threshold: 0.5 },
  );
  watch.observe(advert);

  const open = async () => {
    const lang = document.documentElement.lang.slice(0, 2);
    const reply = await post<{ url: string | null; business: string }>(advert, "click").catch(() => null);
    location.assign(reply ? (reply.url ?? `/${lang}/business/${reply.business}`) : `/${lang}/services`);
  };
  // The button with words and the picture, which the keyboard needs not reach a second time.
  for (const part of advert.querySelectorAll("[data-click]")) part.addEventListener("click", open);
}

const pictureOf = (slide: HTMLElement) => slide.querySelector<HTMLImageElement>("img[data-click]");
for (const picture of document.querySelectorAll<HTMLImageElement>("[data-slide] img[data-click]")) {
  if (picture.complete) continue;
  picture.dataset.waits = "";
  for (const end of ["load", "error"])
    picture.addEventListener(end, () => delete picture.dataset.waits, { once: true });
}

/** Asks for the picture of an advert before it is seen. All others wait, and boxes that a screen does not show ask for none. */
export function prepare(slide: HTMLElement) {
  const video = slide.querySelector<HTMLVideoElement>("video[data-poster]");
  if (video) {
    video.poster = video.dataset.poster!;
    delete video.dataset.poster;
  }
  const picture = pictureOf(slide);
  if (picture) picture.loading = "eager";
  return picture;
}
const near = new IntersectionObserver(
  (entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      near.unobserve(target);
      prepare(target.querySelector<HTMLElement>("[data-slide]:not([hidden])")!);
    }
  },
  { rootMargin: "300px" },
);
for (const show of document.querySelectorAll("[data-show]")) near.observe(show);

const EACH_MS = 6000;
/** The next picture is asked for this long before its turn, and on a weak line the turn waits for it a little. */
const EARLY_MS = 3000;
const PATIENCE_MS = 6000;
const SLIDE = { duration: 620, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
const still = matchMedia("(prefers-reduced-motion: reduce)");

for (const [place, show] of document.querySelectorAll<HTMLElement>("[data-show]").entries()) {
  const slides = [...show.querySelectorAll<HTMLElement>("[data-slide]")];
  const dots = [...show.querySelectorAll<HTMLElement>("[data-dot]")];
  const hold = show.querySelector("[data-pause]");
  if (!hold) continue;
  let now = slides.findIndex((slide) => !slide.hidden);
  let settle = () => {};
  const turn = (by: number) => {
    // A turn that still runs is over at once.
    settle();
    const from = slides[now]!;
    now = (now + by + slides.length) % slides.length;
    const to = slides[now]!;
    prepare(to);
    from.querySelector("video")?.pause();
    to.hidden = false;
    for (const [index, dot] of dots.entries()) dot.toggleAttribute("data-now", index === now);
    // Without movement one fades into the other.
    const [out, into] = still.matches
      ? [{ opacity: [1, 0] }, { opacity: [0, 1] }]
      : [{ translate: ["0", `${-100 * by}%`] }, { translate: [`${100 * by}%`, "0"] }];
    const runs = [from.animate(out, SLIDE), to.animate(into, SLIDE)];
    const done = () => {
      from.hidden = true;
      for (const run of runs) run.cancel();
      settle = () => {};
    };
    settle = done;
    runs[0]!.finished.then(done, () => {});
  };
  // Boxes in view together turn one after the other.
  let since = (place % 4) * -1000;
  for (const button of show.querySelectorAll<HTMLElement>("[data-turn]")) {
    button.addEventListener("click", () => {
      since = 0;
      turn(Number(button.dataset.turn));
    });
  }
  hold.addEventListener("click", () => hold.setAttribute("aria-pressed", String(hold.ariaPressed !== "true")));
  // It waits while somebody reads it, plays it, or does not see it. The big ones lie under the pointer most of the time.
  const read = show.dataset.shape === "side" ? ":hover, :has(:focus-visible)" : ":has(button:hover, :focus-visible)";
  setInterval(() => {
    if (document.hidden || !show.checkVisibility()) return;
    const busy =
      hold.ariaPressed === "true" ||
      show.matches(read) ||
      slides.some((slide) => slide.querySelector("video")?.paused === false);
    since = busy ? Math.min(since, 0) : since + 1000;
    if (since < EACH_MS - EARLY_MS) return;
    const picture = prepare(slides[(now + 1) % slides.length]!);
    if (since < EACH_MS || (since < EACH_MS + PATIENCE_MS && picture?.complete === false)) return;
    since = 0;
    turn(1);
  }, 1000);
}
