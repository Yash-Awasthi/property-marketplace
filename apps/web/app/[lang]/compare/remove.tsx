"use client";

import { useRouter } from "next/navigation";
import { Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { drop } from "@/lib/compare";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";

export function Remove({
  lang,
  id,
  ids,
  fromAddress,
  name,
}: {
  lang: Language;
  id: string;
  ids: string[];
  /** The list is the one in the address, not the one kept by the account. */
  fromAddress: boolean;
  name: string;
}) {
  const t = pick(lang);
  const router = useRouter();
  const { busy, error, run } = useAction();
  const remove = () =>
    run(async () => {
      await drop(id, fromAddress ? undefined : ids);
      if (!fromAddress) return router.refresh();
      const left = ids.filter((other) => other !== id);
      router.replace(`/${lang}/compare${left.length ? `?ids=${left.join(",")}` : ""}`);
    });
  return (
    <>
      <button
        type="button"
        className={`${ui.button} ${ui.quiet}`}
        disabled={busy}
        aria-label={t(`Remove ${name}`, `${name} हटाएँ`)}
        onClick={remove}
      >
        {t("Remove", "हटाएँ")}
      </button>
      <Problem error={error} lang={lang} />
    </>
  );
}
