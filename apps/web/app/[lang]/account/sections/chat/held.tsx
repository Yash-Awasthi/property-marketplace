"use client";

import { Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import type { Language } from "@/lib/site";
import { heldFor, pick } from "@/lib/text";

export interface Held {
  id: string;
  body: string;
  reason: string;
  state: "held" | "review" | "confirmed";
}

/** What was not delivered, why, and what its sender can do about it. */
export function HeldMessages({
  lang,
  items,
  edit,
  reload,
}: {
  lang: Language;
  items: Held[];
  edit: (text: string) => void;
  reload: () => void;
}) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  if (!items.length) return null;
  return (
    <section className={ui.note} aria-label={t("Not delivered", "नहीं पहुँचाए गए")} aria-live="polite">
      <ul className={ui.stack}>
        {items.map((item) => (
          <li key={item.id}>
            <p>
              <q>{item.body}</q>
            </p>
            <p className={ui.help}>{heldFor(lang, item.reason)}</p>
            {item.state === "held" && (
              <div className={ui.row}>
                <button
                  type="button"
                  className={`${ui.button} ${ui.quiet}`}
                  onClick={() => {
                    edit(item.body);
                    document.getElementById("message")?.focus();
                  }}
                >
                  {t("Edit", "बदलें")}
                </button>
                <button
                  type="button"
                  className={`${ui.button} ${ui.quiet}`}
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await api(`/me/held-messages/${item.id}/review`, { method: "POST", body: {} });
                      reload();
                    })
                  }
                >
                  {t("This is a mistake", "यह गलती है")}
                </button>
              </div>
            )}
            {item.state === "review" && (
              <p>{t("One of our staff looks at it. You get a notice.", "हमारे कर्मचारी इसे देखेंगे। आपको सूचना मिलेगी।")}</p>
            )}
            {item.state === "confirmed" && (
              <p>{t("Our staff looked at it. It stays undelivered.", "हमारे कर्मचारी ने देखा। यह नहीं पहुँचाया जाएगा।")}</p>
            )}
          </li>
        ))}
      </ul>
      <Problem error={error} lang={lang} />
    </section>
  );
}
