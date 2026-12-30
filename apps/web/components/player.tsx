import { type ComponentProps, useEffect } from "react";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";

/** A video with our own controls. They work through src/own/video.ts, also where the page is sent without React. */
export function Player({ lang, children, ...video }: ComponentProps<"video"> & { lang: Language }) {
  const t = pick(lang);
  useEffect(() => void import("~/own/video"), []);
  return (
    <div className="own-video" data-still="">
      {/* biome-ignore lint/a11y/useMediaCaption: people send these without a caption file */}
      <video playsInline {...video}>
        {children}
      </video>
      <button type="button" className="own-start" data-video="play" aria-label={t("Play the video", "वीडियो चलाएँ")} />
      <div>
        <button type="button" data-video="play" aria-label={t("Play or pause", "चलाएँ या रोकें")} />
        <input
          type="range"
          data-video="seek"
          min={0}
          max={1000}
          defaultValue={0}
          aria-label={t("Place in the video", "वीडियो में जगह")}
        />
        <output>0:00</output>
        <button type="button" data-video="sound" aria-label={t("Sound on or off", "आवाज़ चालू या बंद")} />
        <button type="button" data-video="large" aria-label={t("Whole screen", "पूरी स्क्रीन")} />
      </div>
    </div>
  );
}
