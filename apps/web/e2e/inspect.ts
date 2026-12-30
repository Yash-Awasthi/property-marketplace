import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** The page can be enlarged to 200%, as WCAG asks. One rule would rather have 500%, and is left out. */
export const axe = (page: Page) => new AxeBuilder({ page }).disableRules("meta-viewport-large");

/** Every screen must work without errors, fit the width and pass the accessibility rules. */
export async function inspect(page: Page, path: string): Promise<string[]> {
  const faults: string[] = [];
  const onConsole = (message: { type(): string; text(): string; location(): { url: string } }) => {
    const missing = path.endsWith("/no-such-page") && message.text().includes("404");
    // A failed request is reported without its address, which is what says which program failed.
    if (message.type() === "error" && !missing) faults.push(`${message.text()} ${message.location().url}`);
  };
  const onError = (error: Error) => faults.push(error.message);
  page.on("console", onConsole);
  page.on("pageerror", onError);
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
  await page.waitForTimeout(250);
  const landed = new URL(page.url()).pathname;
  if (landed !== path.split("?")[0]) faults.push(`led to ${landed}`);
  if ((await page.locator("h1").count()) !== 1) faults.push("needs exactly one main heading");
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 0) faults.push(`is ${over} pixels too wide`);
  const { violations } = await axe(page).analyze();
  faults.push(...violations.map((fault) => `${fault.id}: ${fault.nodes[0]?.html.slice(0, 160)}`));
  page.off("console", onConsole);
  page.off("pageerror", onError);
  return faults.map((fault) => `${path} ${fault}`);
}
