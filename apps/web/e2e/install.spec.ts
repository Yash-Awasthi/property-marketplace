import { expect, test } from "@playwright/test";
import { inspect } from "./inspect";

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

test("without a connection the site shows its own page with the saved list", async ({ page, context }) => {
  await page.goto("/en");
  await page.evaluate(async () => {
    localStorage.setItem(
      "kept:offline-saved",
      JSON.stringify({ at: Date.now(), value: [{ name: "Flat, Lane 3", place: "Shankar Nagar" }] }),
    );
    await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await context.setOffline(true);
  await page.goto("/en/search");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("No connection");
  await expect(page.getByRole("listitem")).toHaveText("Flat, Lane 3, Shankar Nagar");
  await context.setOffline(false);
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("No connection");
});

test("the page without a connection reads well in both languages", async ({ page }) => {
  for (const lang of ["en", "hi"]) expect(await inspect(page, `/offline/${lang}.html`)).toEqual([]);
});
