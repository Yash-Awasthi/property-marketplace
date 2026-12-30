/** Scales the page back when the browser is zoomed past a limit. It loads only then. */
import { fit, scale, setScale, unfit } from "@/lib/scale";

const page = document.documentElement;
const written = new WeakMap<CSSRule, string>();
const first = (rule: CSSRule, text: string) => {
  if (!written.has(rule)) written.set(rule, text);
  return written.get(rule)!;
};
function fitRules(rules: CSSRuleList) {
  for (const rule of rules) {
    if (rule instanceof CSSMediaRule) {
      const own = first(rule, rule.media.mediaText);
      if (/\dpx/.test(own)) rule.media.mediaText = fit(own);
    } else if (rule instanceof CSSStyleRule) {
      const own = written.get(rule) ?? rule.style.cssText;
      if (unfit(own, 2) !== own) rule.style.cssText = unfit(first(rule, own));
    }
    if ("cssRules" in rule) fitRules(rule.cssRules as CSSRuleList);
  }
}
const fitSheets = () => {
  for (const sheet of document.styleSheets) {
    // The rules of another site cannot be read.
    if (!sheet.href || new URL(sheet.href).origin === location.origin) fitRules(sheet.cssRules);
  }
};

export function scaleTo(next: number) {
  const before = scale();
  // The size of a window is not exact, and a hair more or less must not move the page.
  if (next === before || (next !== 1 && Math.abs(next / before - 1) < 0.005)) return;
  const top = scrollY;
  setScale(next);
  fitSheets();
  page.style.zoom = next === 1 ? "" : String(next);
  scrollTo({ top: (top * next) / before, behavior: "instant" });
}

// Parts that load later bring their own rules.
document.addEventListener(
  "load",
  (event) => {
    if (scale() !== 1 && event.target instanceof HTMLLinkElement) fitSheets();
  },
  true,
);
