import { expect, type Page, test } from "@playwright/test";
import { fits, stateOf } from "./people";

const BLACK = "rgb(0, 0, 0)";
const ground = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const choose = (page: Page, name: string) => page.locator("#look").getByText(name, { exact: true }).click();

test.describe("in the settings of an account", () => {
  test.use({ storageState: stateOf("buyer") });

  test("black is black before the first paint, stays on every page, and light comes back", async ({ page }) => {
    const refused: string[] = [];
    page.on("console", (message) => {
      if (/Content Security Policy/i.test(message.text())) refused.push(message.text());
    });
    // The device does not decide on its own.
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/en/account/settings");
    await expect(page.getByRole("radio", { name: "Light", exact: true })).toBeChecked();
    expect(await ground(page)).not.toBe(BLACK);

    await choose(page, "Black");
    await expect.poll(() => ground(page)).toBe(BLACK);
    await fits(page);

    // Looked at while the page is still being read, so before anything of it is painted.
    await page.addInitScript(() => {
      new MutationObserver((_, watch) => {
        if (!document.body) return;
        watch.disconnect();
        (window as { first?: string }).first = document.documentElement.dataset.theme ?? "light";
      }).observe(document, { childList: true, subtree: true });
    });
    for (const path of ["/en", "/hi/search?intent=buy", "/en/account/settings", "/en/no-such-page"]) {
      await page.goto(path);
      expect(await page.evaluate(() => (window as { first?: string }).first), path).toBe("black");
      expect(await ground(page), path).toBe(BLACK);
      await expect(page.locator("meta[name=theme-color]")).toHaveAttribute("content", "#000000");
      await fits(page);
    }

    // Paper stays white.
    await page.emulateMedia({ media: "print" });
    expect(await ground(page)).not.toBe(BLACK);
    await page.emulateMedia({ media: "screen", colorScheme: "light" });

    await page.goto("/en/account/settings");
    await expect(page.getByRole("radio", { name: "Black", exact: true })).toBeChecked();
    await choose(page, "As the device is set");
    await expect.poll(() => ground(page)).not.toBe(BLACK);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect.poll(() => ground(page)).toBe(BLACK);
    await choose(page, "Light");
    await expect.poll(() => ground(page)).not.toBe(BLACK);
    expect(await page.evaluate(() => localStorage.getItem("theme"))).toBeNull();
    expect(refused).toEqual([]);
  });
});

test("a public page offers no choice of colours", async ({ page }) => {
  await page.goto("/en");
  await expect(page.getByText("Colours of the site")).toHaveCount(0);
});
