import { expect, test } from "@playwright/test";
import { asksItself, fits, stateOf } from "./people";
import { runStack } from "./stack";

test("a page that does not exist says so and leads on", async ({ page }) => {
  for (const [path, heading] of [
    ["/en/nothing-here", "This page does not exist"],
    ["/hi/nothing-here", "यह पेज मौजूद नहीं है"],
    ["/en/property/00000000-0000-4000-8000-000000000000", "This page does not exist"],
  ]) {
    const reply = await page.goto(path!);
    expect(reply!.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading!);
    await expect(page.getByRole("banner")).toBeVisible();
    await fits(page);
  }
});

test("feedback names the page it is about and thanks once it is sent", async ({ page }) => {
  await page.goto("/en/tools?area=900");
  await page.getByRole("contentinfo").getByRole("link", { name: "Tell us what you think" }).click();
  await expect(page.getByText("About the page /en/tools")).toBeVisible();
  await page.getByRole("radio", { name: "Good", exact: true }).check();
  await page.getByLabel("What should be better?").fill("A darker map would help at night.");
  await fits(page);
  let sent: unknown;
  await page.route("**/v1/feedback", (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { received: true } });
  });
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/^Thank you/)).toBeVisible();
  expect(sent).toEqual({ rating: 4, body: "A darker map would help at night.", page: "/en/tools" });
});

test.describe("somebody who lost a phone", () => {
  test.use({ ...asksItself, storageState: stateOf("owner") });
  test("signs out on all other devices with one press", async ({ page }) => {
    const here = { id: "1", device: null, createdAt: "2026-01-15T10:00:00.000Z", current: true };
    let ended = false;
    await page.route("**/v1/auth/sessions", (route) => {
      if (route.request().method() === "DELETE") ended = true;
      return route.fulfill({ json: { items: ended ? [here] : [here, { ...here, id: "2", current: false }] } });
    });
    await page.goto("/en/account/settings");
    const button = page.getByRole("button", { name: "Sign out on all other devices" });
    await button.click({ delay: 750 });
    await expect(button).toHaveCount(0);
  });
});

test("while the site is worked on, every page says that it will be back", async ({ browser }) => {
  test.skip(test.info().project.name !== "desktop", "It has a stack of its own");
  test.setTimeout(120_000);
  const kept = { url: process.env.E2E_URL, database: process.env.E2E_DATABASE };
  const stop = await runStack({ MAINTENANCE: "on" }, "test-results/closed.log");
  const url = process.env.E2E_URL!;
  Object.assign(process.env, { E2E_URL: kept.url, E2E_DATABASE: kept.database });
  try {
    const page = await (await browser.newContext()).newPage();
    for (const [path, heading] of [
      ["/en/search?intent=buy", "We are working on the site"],
      ["/hi/account", "साइट पर काम चल रहा है"],
    ]) {
      const reply = await page.goto(`${url}${path}`);
      expect(reply!.status()).toBe(503);
      expect(reply!.headers()["retry-after"]).toBe("300");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading!);
      expect(reply!.headers()["content-security-policy"]).toBeTruthy();
    }
    expect((await page.request.get(`${url}/v1/features`)).status()).toBe(200);
  } finally {
    await stop();
  }
});
