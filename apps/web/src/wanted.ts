import type { ClientDirective } from "astro";
import { fit } from "@/lib/scale";
import { looksSignedIn } from "@/lib/signed-in";

export interface Wanted {
  /** The part shows something of the account. */
  signedIn?: boolean;
  /** The part shows what this browser keeps under this name. */
  kept?: string;
  /** The part shows more on a wide screen. */
  wide?: boolean;
  now?: boolean;
}

const holds = (name: string) => {
  try {
    return Boolean(localStorage.getItem(name) ?? sessionStorage.getItem(name));
  } catch {
    return false;
  }
};

/**
 * `client:wanted`: a part loads when somebody is about to use it. Until then it is plain HTML, and early.ts
 * does the first tap again once it runs. A part that would look different at once starts at once.
 */
const wanted: ClientDirective = (load, { value }, part) => {
  const { signedIn, kept, wide, now } = (typeof value === "object" ? value : {}) as Wanted;
  const signs = ["pointerover", "pointerdown", "focusin", "click", "input", "wanted"];
  const start = async () => {
    for (const sign of signs) part.removeEventListener(sign, start);
    await (await load())();
  };
  if (
    now ||
    (signedIn && looksSignedIn()) ||
    (kept && holds(kept)) ||
    (wide && matchMedia(fit("(min-width: 960px)")).matches) ||
    part.querySelector("details[open]")
  )
    void start();
  else for (const sign of signs) part.addEventListener(sign, start, { passive: true });
};

export default wanted;
