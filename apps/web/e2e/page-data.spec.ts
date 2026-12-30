import { expect, type Page, test } from "@playwright/test";
import { inspect } from "./inspect";

const LANGUAGES = ["en", "hi"] as const;
const NO_ID = "00000000-0000-4000-8000-000000000000";

const content = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .getAttribute(selector.startsWith("link") ? "href" : "content");

/** What a search engine reads: one main address, both languages and a picture. */
async function described(page: Page, path: string) {
  await page.goto(path);
  const canonical = new URL((await content(page, 'link[rel="canonical"]'))!);
  for (const lang of [...LANGUAGES, "x-default"]) {
    await expect(page.locator(`link[rel="alternate"][hreflang="${lang}"]`)).toHaveCount(1);
  }
  const picture = new URL((await content(page, 'meta[property="og:image"]'))!);
  const drawn = await page.request.get(picture.pathname + picture.search);
  expect(drawn.headers()["content-type"]).toBe("image/jpeg");
  expect(await content(page, 'meta[name="description"]')).toBeTruthy();
  return { canonical: canonical.pathname + canonical.search, picture };
}

async function idOf(page: Page, search: string) {
  const reply = await page.request.get(`/v1/search?${search}`);
  return ((await reply.json()) as { items: { id: string }[] }).items[0]!.id;
}

for (const lang of LANGUAGES) {
  test(`each public page names its main address, ${lang}`, async ({ page }) => {
    for (const path of ["", "/search", "/search?intent=rent", "/projects", "/prices", "/commercial", "/guides"]) {
      expect((await described(page, `/${lang}${path}`)).canonical).toBe(`/${lang}${path}`);
    }
  });

  test(`a property has a readable address and no private words in it, ${lang}`, async ({ page }) => {
    const id = await idOf(page, "intent=sale&type=flat");
    const { canonical, picture } = await described(page, `/${lang}/property/${id}`);
    expect(canonical).toMatch(new RegExp(`^/${lang}/property/flat-[a-z-]+-${id}$`));
    expect(picture.search).toBe(`?property=${id}`);
    expect(await inspect(page, canonical)).toEqual([]);
    for (const block of await page.locator('script[type="application/ld+json"]').allTextContents()) {
      expect(block).not.toMatch(/latitude|longitude|streetAddress/);
    }
  });

  test(`a page of a place, ${lang}`, async ({ page }) => {
    const id = await idOf(page, "intent=sale&type=flat");
    const { localityId } = (await (await page.request.get(`/v1/properties/${id}`)).json()) as { localityId: string };
    await page.goto(`/${lang}/in/flats-for-sale/wrong-words-${localityId}`);
    const path = new URL(page.url()).pathname;
    expect(path).not.toContain("wrong-words");
    expect(await inspect(page, path)).toEqual([]);
    await expect(page.locator("main article").first()).toBeVisible();
    // Demonstration properties are not counted, so search engines are told to leave the page.
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    expect((await page.request.get(`/${lang}/in/flats-for-sale/x-${NO_ID}`)).status()).toBe(404);
    expect((await page.request.get(`/${lang}/in/cows-for-sale/x-${localityId}`)).status()).toBe(404);
  });
}

test("a wrong place address leads to the right one for good", async ({ page }) => {
  const id = await idOf(page, "intent=sale&type=flat");
  const { localityId } = (await (await page.request.get(`/v1/properties/${id}`)).json()) as { localityId: string };
  const reply = await page.request.get(`/en/in/flats-for-sale/old-${localityId}`, { maxRedirects: 0 });
  expect(reply.status()).toBe(308);
});

test("a property that never existed is not found", async ({ page }) => {
  expect((await page.request.get(`/en/property/flat-nowhere-${NO_ID}`)).status()).toBe(404);
  expect((await page.request.get(`/share-picture?property=${NO_ID}`)).status()).toBe(404);
  // Words of a stranger are never drawn.
  expect((await page.request.get("/share-picture?property=buy-now")).status()).toBe(404);
});

test("a filtered search is left out", async ({ page }) => {
  await page.goto("/en/search?intent=buy&type=flat");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, follow");
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
});

test("the lists for search engines", async ({ page }) => {
  const robots = await (await page.request.get("/robots.txt")).text();
  expect(robots).toContain("/sitemap.xml");
  expect(robots).toContain("Disallow: /hi/account");
  const index = await (await page.request.get("/sitemap.xml")).text();
  const lists = [...index.matchAll(/<loc>[^<]*(\/sitemaps\/[^<]+)<\/loc>/g)].map((match) => match[1]!);
  expect(lists).toContain("/sitemaps/pages.xml");
  for (const list of lists) {
    const xml = await (await page.request.get(list)).text();
    const urls = xml.match(/<url>/g)?.length ?? 0;
    expect(urls).toBeGreaterThan(0);
    expect(urls).toBeLessThanOrEqual(10_000);
    expect(xml).toContain('hreflang="hi"');
  }
  expect((await page.request.get("/sitemaps/properties-99.xml")).status()).toBe(404);
});
