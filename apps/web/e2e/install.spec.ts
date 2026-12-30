import { expect, test } from "@playwright/test";
import { inspect } from "./inspect";
import { stateOf } from "./people";

test("each language has a manifest whose icons and pages are there", async ({ request }) => {
  for (const lang of ["en", "hi"]) {
    const page = await (await request.get(`/${lang}`)).text();
    expect(page).toContain(`href="/${lang}/site.webmanifest"`);
    const answer = await request.get(`/${lang}/site.webmanifest`);
    expect(answer.headers()["content-type"]).toContain("application/manifest+json");
    const manifest = await answer.json();
    expect(manifest).toMatchObject({ display: "standalone", start_url: `/${lang}?from=home` });
    for (const { src } of manifest.icons) expect((await request.get(src)).headers()["content-type"]).toBe("image/png");
  }
});

test("without a connection the site shows its own page with the saved list", async ({ browser }) => {
  const context = await browser.newContext({ storageState: stateOf("buyer"), baseURL: process.env.E2E_URL });
  const page = await context.newPage();
  const { items } = await (await page.request.get("/v1/search")).json();
  const saved = `/v1/me/saved/${items[0].id}`;
  await page.goto("/en");
  const change = (method: string) =>
    page.evaluate(async ([url, how]) => (await fetch(url!, { method: how })).ok, [saved, method]);
  expect(await change("PUT")).toBe(true);
  await page.goto("/en/account/saved");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("kept:offline-saved")))
    .toContain(items[0].typedAddress);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  // The signal of the browser may come too early or not at all, and the page comes back all the same.
  await context.addInitScript(() => addEventListener("online", (event) => event.stopImmediatePropagation()));
  await context.setOffline(true);
  await page.goto("/en/search");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("No connection");
  await expect(page.getByRole("listitem").filter({ hasText: items[0].typedAddress })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("No connection", { timeout: 20_000 });
  await change("DELETE");
  await context.close();
});

test("the page without a connection reads well in both languages", async ({ page }) => {
  for (const lang of ["en", "hi"]) expect(await inspect(page, `/offline/${lang}.html`)).toEqual([]);
});
