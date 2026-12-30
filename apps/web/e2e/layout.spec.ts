import { expect, type Page, test } from "@playwright/test";
import { stateOf } from "./people";

const PATHS = [
  "",
  "/search?intent=sale",
  "/search?intent=rent&view=map",
  "/projects",
  "/commercial",
  "/prices",
  "/tools",
  "/rera",
  "/trust",
  "/help",
  "/guides",
  "/legal/terms",
  "/listing-prices",
  "/feedback",
  "/services",
  "/advertise",
  "/places",
  "/report",
  "/sign-in",
  "/list",
];
/** The other sizes are measured in public.spec.ts and landing.spec.ts. */
const WIDTHS = [320, 768, 1024, 1920];

/** What is wrong with how the page stands now: sideways movement, cut words, broken buttons, thin small letters. */
function faultsOf(page: Page) {
  return page.evaluate(() => {
    const found = new Set<string>();
    const wide = document.documentElement.clientWidth;
    const name = (part: Element) =>
      `${part.localName} "${(part.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40)}"`;
    if (document.documentElement.scrollWidth > wide) found.add("the page moves sideways");
    for (const part of document.querySelectorAll<HTMLElement>("body *")) {
      if (!part.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const box = part.getBoundingClientRect();
      if (box.width <= 2 || box.height <= 2) continue;
      const style = getComputedStyle(part);
      const words = [...part.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim());
      const over = part.scrollWidth > part.clientWidth + 1;
      if (over && /auto|scroll/.test(style.overflowX)) found.add(`scrolls sideways: ${name(part)}`);
      if (over && words && /hidden|clip/.test(style.overflowX) && style.textOverflow !== "ellipsis")
        found.add(`cut: ${name(part)}`);
      if (words && Number.parseFloat(style.fontSize) < 16 && Number(style.fontWeight) < 450)
        found.add(`thin: ${name(part)}`);
      if (part.localName === "button" && words && part.childElementCount === 0) {
        const range = document.createRange();
        range.selectNodeContents(part);
        const lines = new Set([...range.getClientRects()].map((line) => Math.round(line.top)));
        if (lines.size > 1) found.add(`button on two lines: ${name(part)}`);
      }
    }
    return [...found];
  });
}

async function measure(page: Page, path: string, faults: string[]) {
  await page.goto(path, { waitUntil: "networkidle" });
  const head = await page.evaluate(() => ({
    title: document.title,
    about: document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content,
    picture: document.querySelector<HTMLMetaElement>('meta[property="og:image"]')?.content,
  }));
  for (const [part, value] of Object.entries(head)) if (!value) faults.push(`${path}: no ${part}`);
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    for (const fault of await faultsOf(page)) faults.push(`${path} at ${width}: ${fault}`);
  }
}

for (const lang of ["en", "hi"]) {
  test(`every width holds the visitor pages, ${lang}`, async ({ page }) => {
    test.setTimeout(150_000);
    const faults: string[] = [];
    for (const path of PATHS) await measure(page, `/${lang}${path}`, faults);
    expect(faults).toEqual([]);
  });
}

const SIGNED_IN = {
  owner: ["", "/offers", "/leads", "/messages", "/visits", "/saved", "/settings", "/office"].map(
    (part) => `/account${part}`,
  ),
  admin: ["complaints", "rules", "audit", "switches", "listings", "people"].map((part) => `/staff/${part}`),
} as const;

for (const who of ["owner", "admin"] as const) {
  test.describe(who, () => {
    test.use({ storageState: stateOf(who) });
    for (const lang of ["en", "hi"]) {
      test(`every width holds the pages of the ${who}, ${lang}`, async ({ page }) => {
        test.setTimeout(120_000);
        const faults: string[] = [];
        for (const path of SIGNED_IN[who]) await measure(page, `/${lang}${path}`, faults);
        expect(faults).toEqual([]);
      });
    }
  });
}
