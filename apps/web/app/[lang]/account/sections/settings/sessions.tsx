"use client";

import { Badge, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { deviceName } from "@/lib/device";
import { day } from "@/lib/format";
import { pick } from "@/lib/pick";
import { signOut } from "@/lib/push";
import type { Language } from "@/lib/site";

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
      if (id === "current") {
        await signOut();
        location.assign(`/${lang}`);
      } else {
        await api(`/auth/sessions/${id}`, { method: "DELETE" });
        reload();
      }
    });
  const endOthers = () =>
    run(async () => {
      await api("/auth/sessions", { method: "DELETE" });
      reload();
    });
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
                {deviceName(item.device) || t("Unknown device", "अनजान डिवाइस")}, {day(item.createdAt, lang)}{" "}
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
      {data && data.items.length > 1 && (
        <p>
          <button
            type="button"
            data-hold=""
            className={`${ui.button} ${ui.danger}`}
            disabled={busy}
            onClick={endOthers}
          >
            {t("Sign out on all other devices", "बाकी सभी डिवाइसों से साइन आउट करें")}
          </button>
        </p>
      )}
    </section>
  );
}
