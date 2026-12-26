"use client";

import { Badge, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";

export function Sessions({ lang }: { lang: Language }) {
  const t = pick(lang);
  const {
    data,
    error: fault,
    reload,
  } = useLoad<{
    items: { id: string; device: string | null; createdAt: string; current: boolean }[];
  }>("/auth/sessions");
  const { busy, error, run } = useAction();
  const end = (id: string) =>
    run(async () => {
      await api(`/auth/sessions/${id}`, { method: "DELETE" });
      if (id === "current") location.assign(`/${lang}`);
      else reload();
    });
  const short = (device: string | null) =>
    [
      /Edg|Chrome|Firefox|Safari/.exec(device ?? "")?.[0],
      /Android|iPhone|iPad|Windows|Mac OS|Linux/.exec(device ?? "")?.[0],
    ]
      .filter(Boolean)
      .join(", ") || t("Unknown device", "अनजान उपकरण");
  return (
    <section className={ui.section}>
      <h2>{t("Where you are signed in", "आप कहाँ साइन इन हैं")}</h2>
      <Problem error={error} lang={lang} />
      {!data && <Waiting error={fault} lang={lang} retry={reload} />}
      <ul className={ui.items}>
        {data?.items.map((item) => (
          <li key={item.id}>
            <div className={`${ui.row} ${ui.between}`}>
              <span>
                {short(item.device)}, {day(item.createdAt, lang)}{" "}
                {item.current && <Badge tone="good">{t("This one", "यही")}</Badge>}
              </span>
              <button
                type="button"
                className={`${ui.button} ${ui.quiet}`}
                disabled={busy}
                onClick={() => end(item.current ? "current" : item.id)}
              >
                {t("Sign out", "साइन आउट")}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
