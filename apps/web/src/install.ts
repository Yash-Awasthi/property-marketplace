import type { Language } from "@/lib/site";
import { INSTALL_LATER } from "@/lib/useful";
import { atEnd, show } from "./with-react";

/** Offers to install the site, unless that was put off in the last two months. */
export async function hint(lang: Language, offered: Event | null) {
  let last: number;
  try {
    last = Number(localStorage.getItem(INSTALL_LATER));
  } catch {
    return;
  }
  if (Date.now() - last < 60 * 86_400_000 || document.querySelector("[data-install]")) return;
  const holder = atEnd();
  holder.dataset.install = "";
  const { InstallHint } = await import("@/components/install-hint");
  await show(holder, ({ createElement }) =>
    createElement(InstallHint, { lang, offered: offered as never, close: () => holder.remove() }),
  );
}
