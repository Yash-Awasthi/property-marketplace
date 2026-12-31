import { expect, test } from "@playwright/test";
import { noWorker, stateOf } from "./people";

test.use(noWorker);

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

test("a form of the account keeps what is typed and pressed before its own code is here", async ({ browser }) => {
  const context = await browser.newContext({ storageState: stateOf("broker"), baseURL: process.env.E2E_URL });
  const page = await context.newPage();
  const { items } = await (await page.request.get("/v1/me/offers")).json();
  const { id } = items.find((item: { intent: string }) => item.intent === "sale");
  let start = () => {};
  const held = new Promise<void>((done) => {
    start = done;
  });
  await page.route(/\/_astro\/offer\..*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  // Only the question counts. The offer stays as it is for the other tests.
  await page.route(`**/v1/offers/${id}*/**`, (route) =>
    route.request().method() === "GET" ? route.continue() : route.abort(),
  );
  await page.route(`**/v1/offers/${id}`, (route) =>
    route.request().method() === "GET" ? route.continue() : route.abort(),
  );
  await page.goto(`/en/account/offers/${id}`, { waitUntil: "commit" });
  const words = page.getByLabel("Description", { exact: true });
  await words.fill("Typed before the code was here");
  // All the rest of the page runs by now. The other tests may have left notices, which the name counts.
  await expect(page.getByRole("link", { name: /^My account/ }).first()).toBeVisible();
  await page.waitForTimeout(1500);
  const asked = page.waitForRequest((request) => request.method() !== "GET" && request.url().includes(id));
  await page.locator("form").filter({ has: words }).getByRole("button", { name: "Save", exact: true }).click();
  start();
  expect((await asked).postData()).toContain("Typed before the code was here");
  await expect(words).toHaveValue("Typed before the code was here");
  expect(new URL(page.url()).search).toBe("");
  await context.close();
});
test("a button whose part is not loaded yet works at the first tap", async ({ page }) => {
  const loaded: string[] = [];
  page.on("request", (request) => request.resourceType() === "script" && loaded.push(request.url()));
  await page.setViewportSize({ width: 412, height: 839 });
  await page.goto("/en/search?intent=sale&type=home", { waitUntil: "networkidle" });
  const before = loaded.length;
  await page.getByRole("button", { name: "Show the map" }).click();
  await expect(page.getByRole("button", { name: "Show the list only" })).toBeVisible();
  expect(loaded.length).toBeGreaterThan(before);
  await page.getByRole("button", { name: "Save this search" }).click();
  await expect(page).toHaveURL(/\/en\/sign-in\?next=/);
});

test("a click by a screen reader, with no pointer before it, works on a part that is not loaded yet", async ({
  page,
}) => {
  await page.goto("/en/search?intent=sale&type=home", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Save this search" }).evaluate((button: HTMLElement) => button.click());
  await expect(page).toHaveURL(/\/en\/sign-in\?next=/);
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
