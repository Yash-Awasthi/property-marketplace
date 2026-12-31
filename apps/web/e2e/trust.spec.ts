import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { checkLegalTexts, DOCS, legalText } from "../lib/legal-texts";
import { stateOf, type Who } from "./people";

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");

const visitor = (browser: Browser, who?: Who) =>
  browser.newContext({
    ...(who && { storageState: stateOf(who) }),
    baseURL: process.env.E2E_URL,
    timezoneId: "Asia/Kolkata",
  });

/** A change asked for from a page of the site, as the site itself sends it. */
const call = <T>(page: Page, path: string, body?: unknown) =>
  page.evaluate(
    async ([path, body]) => {
      const response = await fetch(`/v1${path as string}`, {
        ...(body !== undefined && {
          method: "POST",
          headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
          body: JSON.stringify(body),
        }),
      });
      if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
      return response.json();
    },
    [path, body] as const,
  ) as Promise<T>;

async function signIn(page: Page, phone: string, name?: string) {
  await page.goto("/en/sign-in");
  await page.getByLabel(/mobile/i).fill(phone);
  await page.getByRole("button", { name: "Send the code" }).click();
  const code = page.getByLabel("6-digit code");
  // The tests ask for many codes from one address, so the browser may have to solve a small task first.
  await expect(code).toBeVisible({ timeout: 40_000 });
  const { text } = await (await page.request.get(`/v1/dev/last-text?to=${phone}`)).json();
  await code.fill(/\b\d{6}\b/.exec(text)![0]);
  if (name) {
    await page.getByLabel("Your name").fill(name);
    await page.getByLabel("I am 18 or over.").check();
    await page.getByRole("button", { name: "Create my account" }).click();
  }
}

async function propertyId(page: Page) {
  await page.goto("/en/search?intent=buy");
  const href = await page.locator("article a[href*='/property/']").first().getAttribute("href");
  return /\/property\/(?:[^/?]*-)?([0-9a-f]{8}-[0-9a-f-]{27})/.exec(href!)![1]!;
}

async function report(page: Page, words: string) {
  await page.goto(`/en/report?type=property&id=${await propertyId(page)}`);
  await page.getByLabel("Tell us what happened").fill(words);
  await page.getByRole("button", { name: "Send the report" }).click();
  await expect(page.getByText(/Your report number is/)).toBeVisible();
}

test("a visitor reports a property, keeps a copy and adds to it", async ({ page }) => {
  await report(page, "The house in these photos is not at this address.");
  const number = /\d+/.exec(await page.getByText(/Your report number is/).innerText())![0];
  const code = await page.locator("code").innerText();
  await expect(page.getByText(/First answer by .* Decision by/)).toBeVisible();
  await expect(page.getByText(/Complaints desk/)).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save a copy" }).click();
  expect((await download).suggestedFilename()).toBe(`report-${number}.txt`);
  await expect(page.getByText("Files can be added only to a report made while signed in.")).toBeVisible();

  await page.goto("/en/report");
  await page.getByLabel("Report number").fill(number);
  await page.getByLabel("Code").fill(code);
  await page.getByRole("button", { name: "Show" }).click();
  await page.getByLabel("Add something").fill("I went there again today.");
  await page.getByRole("button", { name: "Add to the report" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "I went there again today." })).toBeVisible();
});

test("a signed-in reporter adds a file", async ({ browser }) => {
  const context = await visitor(browser, "buyer");
  const page = await context.newPage();
  await report(page, "A paper that was shown to me is attached.");
  await page.getByLabel("Add a file").setInputFiles({ name: "paper.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(page.getByText("Added to your report.")).toBeVisible();
  await context.close();
});

test("a message is reported only by someone signed in, from the chat", async ({ page }) => {
  await page.goto("/en/report?type=message&id=00000000-0000-4000-8000-000000000000");
  await expect(page.getByText("A message can be reported only from the chat.")).toBeVisible();
  await expect(page.getByText("Sign in to report a message.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send the report" })).toHaveCount(0);
});

test("the trust page explains each number", async ({ page }) => {
  await page.goto("/en/trust");
  await expect(page.getByRole("heading", { name: "What each number means" })).toBeVisible();
  await expect(page.getByText("Offers that went because their seller was banned.")).toBeVisible();
  await expect(page.getByText("Half of the reports were decided faster than this, half slower.")).toBeVisible();
});

test("a banned person reaches the appeal and nothing else, and appeals once", async ({ browser }) => {
  test.setTimeout(120_000);
  const phone = `98${String(Date.now()).slice(-8)}`;
  const person = await (await visitor(browser)).newPage();
  await signIn(person, phone, "Banned Person");
  await person.waitForURL((url) => url.pathname === "/en/account");
  const { id } = await call<{ id: string }>(person, "/me");

  const reviewer = await (await visitor(browser, "reviewer")).newPage();
  await reviewer.goto("/en");
  const asked = await call<{ id: string }>(reviewer, `/staff/accounts/${id}/action`, {
    action: "suspend",
    reason: "Asked buyers for money before any visit.",
  });
  const admin = await (await visitor(browser, "admin")).newPage();
  await admin.goto("/en");
  await call(admin, `/staff/approvals/${asked.id}`, { decision: "approved" });

  await person.context().clearCookies();
  await signIn(person, phone);
  await person.waitForURL((url) => url.pathname === "/en/appeal");
  await expect(person.getByText("Your account is banned.")).toBeVisible();
  await person.getByLabel("Why is this wrong?").fill("I never asked anyone for money.");
  await person.getByRole("button", { name: "Send the appeal" }).click();
  await expect(person.getByText("A different reviewer will decide your appeal.")).toBeVisible();
  await expect(person.getByLabel("Why is this wrong?")).toHaveCount(0);
});

test("a draft legal text stops the build of a real site only", () => {
  expect(() => checkLegalTexts({ production: false })).not.toThrow();

  const folder = mkdtempSync(join(tmpdir(), "legal-"));
  const write = (name: string, text: string) => writeFileSync(join(folder, name), text);
  try {
    for (const { file } of Object.values(DOCS)) write(file, "# Title\n\nSee [the policy](other.md).\n");
    expect(() => checkLegalTexts({ folder, production: true })).not.toThrow();

    write(DOCS.terms.file, "# Terms\n\nBetween you and [legal company name].\n");
    expect(() => checkLegalTexts({ folder, production: true })).toThrow(DOCS.terms.file);

    write(DOCS.terms.file, "# Terms\n\nFinal.\n");
    mkdirSync(join(folder, "hi"));
    write(join("hi", DOCS.privacy.file), "# निजता\n\nसंस्करण [ ]\n");
    expect(() => checkLegalTexts({ folder, production: true })).toThrow(`hi/${DOCS.privacy.file}`);
    expect(legalText("privacy", "hi", { folder }).written).toBe("hi");
    expect(legalText("terms", "hi", { folder }).written).toBe("en");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
