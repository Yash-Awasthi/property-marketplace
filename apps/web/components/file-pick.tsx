"use client";

import { type ChangeEvent, type ComponentProps, useState } from "react";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { Icon } from "./icon";

export const sizeOfFile = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(bytes < 10_485_760 ? 1 : 0)} MB`;

/** A place to tap or to drop files on. The field of the browser lies unseen over it, so both work by themselves. */
export function FilePick({ lang, onChange, ...rest }: ComponentProps<"input"> & { lang: Language }) {
  const t = pick(lang);
  const [chosen, setChosen] = useState<{ name: string; size: number }[]>([]);
  const [over, setOver] = useState(false);
  const change = (event: ChangeEvent<HTMLInputElement>) => {
    const field = event.target;
    onChange?.(event);
    // Who sends the file at once empties the field again.
    setChosen([...(field.files ?? [])].map(({ name, size }) => ({ name, size })));
  };
  const only = chosen.length === 1 ? chosen[0] : undefined;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the events only colour it, the field inside takes the file
    <div
      className="own-file"
      data-over={over ? "" : undefined}
      data-set={chosen.length ? "" : undefined}
      onDragEnter={() => setOver(true)}
      onDragLeave={() => setOver(false)}
      onDrop={() => setOver(false)}
    >
      <input {...rest} type="file" onChange={change} />
      <div aria-hidden="true">
        <span>
          <Icon name={chosen.length ? "check" : "arrow-up"} size={22} />
        </span>
        <strong>
          {only
            ? only.name
            : chosen.length
              ? t(`${chosen.length} files chosen`, `${chosen.length} फ़ाइलें चुनी गईं`)
              : over
                ? t("Let go to add", "जोड़ने के लिए छोड़ें")
                : t("Choose from this device", "इस डिवाइस से चुनें")}
        </strong>
        <small>{only ? sizeOfFile(only.size) : t("or drop it here", "या यहाँ खींच लाएँ")}</small>
      </div>
    </div>
  );
}
