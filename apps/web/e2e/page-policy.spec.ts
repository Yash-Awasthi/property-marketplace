import { expect, type Page, test } from "@playwright/test";

const INSERTED = `<script>window.hit = "inline"</script><img src="/none.png" onerror="window.hit = 'handler'">
  <script src="https://strange.example/x.js"></script><base href="https://strange.example/">`;

const policyOf = (headers: Record<string, string>) => headers["content-security-policy"] ?? "";
const numberIn = (policy: string) => /'nonce-([^']+)'/.exec(policy)?.[1];

/** One page of each kind. */
async function kinds(page: Page): Promise<string[]> {
  const { items } = await (await page.request.get("/v1/search?intent=sale")).json();
  const property = await (await page.request.get(`/v1/properties/${items[0].id}`)).json();
  return [
    "/en",
    "/hi/search?intent=buy",
    `/en/property/${property.id}`,
    `/hi/locality/${property.localityId}`,
    `/en/seller/${property.sellers[0].sellerId}`,
    "/en/prices",
    "/hi/legal/privacy",
    "/en/tools",
    "/en/sign-in",
    "/en/no-such-page",
  ];
}

test("our own scripts run on every kind of page and nothing is refused", async ({ page }) => {
  const refused: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy/i.test(message.text())) refused.push(`${page.url()} ${message.text()}`);
  });
  const numbers = new Set<string>();
  for (const path of await kinds(page)) {
    const answer = await page.goto(path, { waitUntil: "networkidle" });
    const number = numberIn(policyOf(answer!.headers()));
    expect(number, path).toBeTruthy();
    numbers.add(number!);
    expect(policyOf(answer!.headers())).not.toMatch(/script-src[^;]*'unsafe-(inline|eval)'/);
    const bare = [...(await answer!.text()).matchAll(/<script(?![^>]*\bnonce=)([^>]*)>/g)];
    expect(
      bare.filter(([, given]) => !/src=|application\/ld\+json/.test(given!)),
      path,
    ).toEqual([]);
  }
  expect(numbers.size).toBe(10);
  expect(refused).toEqual([]);
});

test("a script that somebody inserted does not run", async ({ page }) => {
  for (const path of await kinds(page)) {
    await page.route(
      (url) => /^\/(en|hi)/.test(url.pathname),
      async (route) => {
        const answer = await route.fetch();
        const body = (await answer.text()).replace("<body>", `<body>${INSERTED}`);
        expect(body).toContain("strange.example");
        await route.fulfill({ response: answer, body });
      },
      { times: 1 },
    );
    await page.goto(path, { waitUntil: "networkidle" });
    expect(await page.evaluate(() => (window as { hit?: string }).hit ?? "nothing"), path).toBe("nothing");
    expect(await page.evaluate(() => document.baseURI), path).not.toContain("strange.example");
  }
});

test("a visitor cannot choose the number, and reports are taken", async ({ request }) => {
  const answer = await request.get("/en", { headers: { "content-security-policy": "script-src 'nonce-mine'" } });
  expect(await answer.text()).not.toContain('nonce="mine"');
  const report = { "csp-report": { "document-uri": "https://x.example/en", "effective-directive": "script-src-elem" } };
  expect((await request.post("/page-report", { data: report })).status()).toBe(204);
  expect((await request.post("/page-report", { data: "nothing" })).status()).toBe(400);
});
