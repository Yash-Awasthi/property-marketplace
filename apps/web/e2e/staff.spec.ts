import { expect, test } from "@playwright/test";
import { inspect } from "./inspect";
import { stateOf } from "./people";

const LANGUAGES = ["en", "hi"] as const;
const PATHS = [
  "/staff",
  "/staff/offers",
  "/staff/complaints",
  "/staff/joined",
  "/staff/papers",
  "/staff/signals",
  "/staff/land-record",
  "/staff/people",
  "/staff/professionals",
  "/staff/plans",
  "/staff/rules",
  "/staff/audit",
  "/staff/orders",
  "/staff/incidents",
  "/staff/security-log",
  "/staff/switches",
];

for (const lang of LANGUAGES) {
  test(`admin screens, ${lang}`, async ({ browser, contextOptions, isMobile, viewport, userAgent }) => {
    test.setTimeout(150_000);
    const context = await browser.newContext({
      ...contextOptions,
      isMobile,
      viewport,
      userAgent,
      storageState: stateOf("admin"),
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

test("staff record an order and finish it", async ({ browser, contextOptions, isMobile, viewport, userAgent }) => {
  const context = await browser.newContext({
    ...contextOptions,
    isMobile,
    viewport,
    userAgent,
    storageState: stateOf("reviewer"),
  });
  const page = await context.newPage();
  await page.goto("/en/staff/orders");
  const reference = `Case ${Date.now()}`;
  await page.getByLabel("Name of the court or office").fill("District Court, Raipur");
  await page.getByLabel("Case or letter number").fill(reference);
  await page.getByLabel("About", { exact: true }).selectOption("other");
  await page.getByLabel("What it asks for").fill("Say whether this person has an account");
  await page.getByRole("button", { name: "Save the order" }).click();
  const order = page.getByRole("listitem").filter({ hasText: reference });
  await expect(order).toContainText("Act by");
  await order.getByLabel("What was done (recorded)").fill("Answered by letter");
  await order.getByRole("button", { name: "Information was given" }).click();
  await expect(order).toHaveCount(0);
  await page.getByLabel("Show finished orders too").check();
  await expect(order).toContainText("Answered by letter");
  await context.close();
});
