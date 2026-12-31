/**
 * The colours of the site on this device. Light unless somebody chose another in the settings: nothing asks for it, and
 * a page is kept in one form for everybody, so the browser sets it.
 */
export const THEMES = ["light", "black", "device"] as const;
export type Theme = (typeof THEMES)[number];

const KEY = "theme";

/**
 * Stands in the head of every page as it is written here, before anything is painted. The policy of the page names its
 * hash (src/middleware.ts). A choice in the settings, or in another tab, comes as a "storage" event.
 */
export const THEME_SCRIPT = `(() => {
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const set = () => {
    let choice;
    try {
      choice = localStorage.getItem("${KEY}");
    } catch {}
    const black = choice === "black" || (choice === "device" && dark.matches);
    const page = document.documentElement;
    if (black) page.dataset.theme = "black";
    else delete page.dataset.theme;
    document.querySelector("meta[name=theme-color]").content = black ? "#000000" : "#7d1538";
  };
  set();
  dark.addEventListener?.("change", set);
  addEventListener("storage", set);
  addEventListener("pageshow", set);
})()`;

export function chosenTheme(): Theme {
  try {
    return THEMES.find((theme) => theme === localStorage.getItem(KEY)) ?? "light";
  } catch {
    return "light";
  }
}

/** False where the browser keeps nothing, so that the choice does not look saved. */
export function chooseTheme(theme: Theme): boolean {
  try {
    if (theme === "light") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {
    return false;
  }
  dispatchEvent(new Event("storage"));
  return true;
}

export const isBlack = () => document.documentElement.dataset.theme === "black";
