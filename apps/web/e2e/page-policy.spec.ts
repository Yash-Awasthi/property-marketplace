import { createHash } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

const INSERTED = `<script>window.hit = "inline"</script><img src="/none.png" onerror="window.hit = 'handler'">
  <script src="https://strange.example/x.js"></script><base href="https://strange.example/">`;

const policyOf = (headers: Record<string, string>) => headers["content-security-policy"] ?? "";
const scriptsOf = (policy: string) => /(?:^|; )script-src ([^;]*)/.exec(policy)?.[1] ?? "";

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
  for (const path of await kinds(page)) {
    const answer = await page.goto(path, { waitUntil: "networkidle" });
    const allowed = scriptsOf(policyOf(answer!.headers()));
    expect(allowed, path).not.toMatch(/'unsafe-|\*|https?:/);
    // Every script written into the page is one that the policy names.
    for (const [, given, text] of (await answer!.text()).matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (/src=|application\/ld\+json/.test(given!)) continue;
      expect(allowed, path).toContain(`'sha256-${createHash("sha256").update(text!).digest("base64")}'`);
    }
  }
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

test("a visitor cannot choose what may run, and reports are taken", async ({ request }) => {
  const answer = await request.get("/en", { headers: { "content-security-policy": "script-src 'nonce-mine'" } });
  expect(policyOf(answer.headers())).not.toContain("nonce");
  const report = { "csp-report": { "document-uri": "https://x.example/en", "effective-directive": "script-src-elem" } };
  expect((await request.post("/page-report", { data: report })).status()).toBe(204);
  expect((await request.post("/page-report", { data: "nothing" })).status()).toBe(400);
});
