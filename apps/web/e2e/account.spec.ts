import { expect, test } from "@playwright/test";
import { inspect } from "./inspect";
import { stateOf } from "./people";

const LANGUAGES = ["en", "hi"] as const;
const PATHS = [
  "/list",
  "/account",
  "/account/offers",
  "/account/messages",
  "/account/visits",
  "/account/saved",
  "/account/requests",
  "/account/reports",
  "/account/experts",
  "/account/settings",
];

for (const lang of LANGUAGES) {
  test(`owner screens, ${lang}`, async ({ browser, contextOptions, isMobile, viewport, userAgent }) => {
    test.setTimeout(150_000);
    const context = await browser.newContext({
      ...contextOptions,
      isMobile,
      viewport,
      userAgent,
      storageState: stateOf("owner"),
    });
    const page = await context.newPage();
    const faults: string[] = [];
    for (const path of PATHS) {
      faults.push(...(await inspect(page, `/${lang}${path}`)));
      if (process.env.PICTURES) {
        const name = `${lang}${path}`.replace(/\W+/g, "-");
        await page.screenshot({ path: `test-results/pictures/${isMobile ? "phone" : "desktop"}-${name}.png` });
      }
    }
    expect(faults).toEqual([]);
    await context.close();
  });
}

test("a nominee is saved, shown again and removed", async ({
  browser,
  contextOptions,
  isMobile,
  viewport,
  userAgent,
}) => {
  const context = await browser.newContext({
    ...contextOptions,
    isMobile,
    viewport,
    userAgent,
    storageState: stateOf("buyer"),
  });
  const page = await context.newPage();
  await page.goto("/en/account/settings");
  await page.getByLabel("Nominee’s name").fill("Asha");
  await page.getByLabel("Relation to you").fill("Sister");
  await page.getByLabel("Their mobile number or email").fill("9222222222");
  await page.getByRole("button", { name: "Save the nominee" }).click();
  await expect(page.getByRole("button", { name: "Change the nominee" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Their mobile number or email")).toHaveValue("+919222222222");
  await page.getByRole("button", { name: "Remove the nominee" }).click();
  await expect(page.getByRole("button", { name: "Save the nominee" })).toBeVisible();
  await context.close();
});
