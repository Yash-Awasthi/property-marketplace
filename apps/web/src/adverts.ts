const post = async <T>(advert: HTMLElement, what: "seen" | "click") => {
  const { api } = await import("@/lib/api");
  const { advert: id, token } = advert.dataset;
  return api<T>(`/adverts/${id}/${what}`, { method: "POST", body: { token } });
};

/** An advert counts after half of it was in view for a second. */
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

  advert.querySelector("[data-click]")?.addEventListener("click", async () => {
    const lang = document.documentElement.lang.slice(0, 2);
    const reply = await post<{ url: string | null; business: string }>(advert, "click").catch(() => null);
    location.assign(reply ? (reply.url ?? `/${lang}/business/${reply.business}`) : `/${lang}/services`);
  });
}

export {};
