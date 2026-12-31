import { expect, type Locator, type Page, test } from "@playwright/test";
import { stateOf } from "./people";

const inside = ".page-bar[data-inside]:not([hidden], [inert])";
const scrolled = (box: Locator) => box.evaluate((element) => element.scrollTop);

async function openTypes(page: Page, height: number) {
  await page.setViewportSize({ width: 1280, height });
  await page.goto("/en", { waitUntil: "networkidle" });
  const field = page.locator("select[name=type]").first();
  await field.click();
  const list = page.getByRole("listbox", { name: "Property type" });
  await expect(list).toBeVisible();
  // The panel grows into its place.
  await list.evaluate((element) =>
    Promise.all(
      element
        .closest(".own")!
        .getAnimations({ subtree: true })
        .map((one) => one.finished),
    ),
  );
  return { field, list };
}

test("a list has one column where it fits, and stands below its field", async ({ page }) => {
  const { field, list } = await openTypes(page, 1300);
  await expect(list).not.toHaveAttribute("data-rows");
  await expect(list).not.toHaveAttribute("data-scrolls");
  await expect(page.locator(inside)).toHaveCount(0);
  expect((await list.boundingBox())!.y).toBeGreaterThan((await field.boundingBox())!.y);
});

test("a list that does not fit has two columns, and then scrolls with a bar clear of its edge", async ({ page }) => {
  const { field, list } = await openTypes(page, 700);
  await expect(list).toHaveAttribute("data-rows");
  await expect(list).toHaveAttribute("data-scrolls");
  const grip = page.locator(`${inside} > i`);
  await expect(grip).toBeVisible();
  const [box, bar, from] = [(await list.boundingBox())!, (await grip.boundingBox())!, (await field.boundingBox())!];
  expect(box.y).toBeGreaterThan(from.y);
  expect(box.x + box.width - (bar.x + bar.width)).toBeGreaterThanOrEqual(3);
  expect(bar.y - box.y).toBeGreaterThanOrEqual(8);

  const [x, y] = [bar.x + bar.width / 2, bar.y + bar.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 20);
  await expect.poll(() => scrolled(list)).toBe(20);
  await page.mouse.down();
  await page.mouse.move(x - 40, y + 200, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => list.evaluate((one) => one.scrollHeight - one.clientHeight - one.scrollTop)).toBeLessThan(2);
  // The press was not one beside the list, and took no focus from it.
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(page.locator(inside)).toHaveCount(0);
});

test("the bar of the page moves it, and is glass over a photo", async ({ page }) => {
  await page.goto("/en", { waitUntil: "networkidle" });
  const bar = page.locator(".page-bar:not([data-inside])");
  const glass = () => bar.evaluate((element) => Number(element.style.getPropertyValue("--thumb-glass")));
  await expect.poll(glass).toBeGreaterThan(0.5);
  const grip = (await bar.locator("i").boundingBox())!;
  const [x, y] = [grip.x + grip.width / 2, grip.y + grip.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 100, { steps: 4 });
  await page.mouse.up();
  const down = await page.evaluate(() => scrollY);
  expect(down).toBeGreaterThan(200);
  await page.mouse.click(x, grip.y + 4);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(down);
});

test("a finger has the bar of the phone", async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } });
  const page = await context.newPage();
  await page.goto("/en", { waitUntil: "networkidle" });
  await expect(page.locator(".page-bar")).toHaveCount(0);
  await context.close();
});

test.describe("signed in", () => {
  test.use({ storageState: stateOf("owner") });

  test("the name and the menu share one line at every width", async ({ page }) => {
    for (const lang of ["en", "hi"]) {
      await page.goto(`/${lang}`, { waitUntil: "networkidle" });
      for (const width of [320, 420, 768, 1000, 1120, 1262, 1366, 1920]) {
        await page.setViewportSize({ width, height: 800 });
        const [name, menu] = await page.evaluate(() =>
          ["header a", "header nav"].map((one) => {
            const { top, bottom } = document.querySelector(one)!.getBoundingClientRect();
            return (top + bottom) / 2;
          }),
        );
        expect(Math.abs(name! - menu!), `${lang} at ${width}`).toBeLessThan(6);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      }
    }
  });
});
