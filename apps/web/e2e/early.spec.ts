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
  // Only the question counts. A real one would use up a code of the hour that the other tests share.
  await page.route("**/v1/auth/codes", (route) => route.abort());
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

test("a part that does not load says so and offers another try", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "signed_in", value: "1", url: baseURL! }]);
  const reported = page.waitForRequest("**/page-report");
  await page.route(/\/_astro\/notices\..*\.js/, (route) => route.abort());
  await page.goto("/hi/account");
  await expect(page.getByRole("heading", { name: "यह पेज नहीं दिखाया जा सका" })).toBeVisible();
  expect((await reported).headers()["content-type"]).toBe("application/json");
  await page.unroute(/\/_astro\/notices\..*\.js/);
  await page.getByRole("button", { name: "फिर कोशिश करें" }).click();
  await expect(page.getByRole("heading", { name: "यह पेज नहीं दिखाया जा सका" })).toHaveCount(0);
});
