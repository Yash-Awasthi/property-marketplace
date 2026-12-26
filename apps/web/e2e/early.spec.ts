import { expect, test } from "@playwright/test";

test("what is typed and pressed before the page runs is not lost", async ({ page }) => {
  let start = () => {};
  const held = new Promise<void>((done) => {
    start = done;
  });
  await page.route(/\/_astro\/.*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/en/sign-in", { waitUntil: "commit" });
  await page.getByLabel(/mobile/i).fill("+919800012");
  await page.getByLabel(/mobile/i).fill("early@example.in");
  await page.getByRole("button", { name: "Send the code" }).click();
  await expect(page.getByLabel(/code/i)).toHaveCount(0);
  const asked = page.waitForRequest((request) => request.url().endsWith("/v1/auth/codes"));
  start();
  expect((await asked).postData()).toContain("early@example.in");
});

test("a sum typed before the page runs is worked out", async ({ page }) => {
  let start = () => {};
  const held = new Promise<void>((done) => {
    start = done;
  });
  await page.route(/\/_astro\/.*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/en/tools", { waitUntil: "commit" });
  await page.getByLabel("Loan amount").fill("25 lakh");
  await page.getByLabel("Yearly interest").fill("8.5");
  await page.getByLabel("Years").fill("20");
  start();
  await expect(page.locator("#emi").getByRole("status")).toContainText("₹21,69");
  await expect(page.getByLabel("Loan amount")).toHaveValue("25 lakh");
});
