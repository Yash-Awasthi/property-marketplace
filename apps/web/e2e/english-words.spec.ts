import { type Browser, expect, type Page, test } from "@playwright/test";
import { englishWords } from "../lib/format";
import { close, codeIn, contact, daysAhead, go, newPerson, PEOPLE, seller, write } from "./people";
import { runStack } from "./stack";

/**
 * No English on any Hindi page. This runs on a database of its own, so that the only typed
 * texts are the demonstration data, which carries the mark ⟦ ⟧ there, and this test's own Hindi.
 */

/** Names, units and codes that are written so in Hindi too, beside those `englishWords` knows. */
const NAMES = new Set([
  // The site itself, and the link to its English pages.
  ...["Naksha", "English"],
  // Indian shorthand that has no Hindi form in use.
  ...["OTP", "BHK", "EMI", "QR", "TDS", "GPS"],
  // File formats and sizes.
  ...["PDF", "JPEG", "PNG", "WebP", "GLB", "CSV", "MB", "GB"],
  ...["MP4", "MOV", "WebM", "PLY", "SPZ", "SPLAT"],
  // Browsers and systems a person signed in with, and the number of the paper P-II.
  ...["Chrome", "Android", "Linux", "II"],
  // Keys of a keyboard, the program a browser runs, the authority that issues Aadhaar.
  ...["Enter", "Backspace", "JavaScript", "UIDAI"],
  // State codes, language codes, and the two halves of a day as Indian Hindi writes them.
  ...["CG", "UP", "hi", "en", "am", "pm"],
]);

/** Said as they stand: the body computer incidents go to, and the choice on the UIDAI site. */
const PHRASES = /CERT-In|Masked Aadhaar/g;
const NOT_WORDS = [
  /⟦[^⟧]*(⟧|$)/g,
  // Identifiers and web addresses.
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,
  /\b([\w-]+@)?[\w-]+(\.[\w-]+)*\.(in|com|org)\b\S*/g,
  PHRASES,
];

const PUBLIC = [
  "",
  "/search?intent=buy",
  "/search?intent=rent&view=map",
  "/projects",
  "/commercial",
  "/prices",
  "/prices?intent=rent&type=home",
  "/tools",
  "/rera",
  "/compare",
  "/trust",
  "/help",
  "/guides",
  "/legal/terms",
  "/legal/privacy",
  "/legal/ranking",
  "/legal/fair",
  "/listing-prices",
  "/feedback",
  "/services",
  "/places",
  "/legal/grievance",
  "/report",
  "/sign-in",
  "/no-such-page",
];

const ACCOUNT = [
  "",
  "/offers",
  "/messages",
  "/visits",
  "/saved",
  "/requests",
  "/reports",
  "/experts",
  "/payments",
  "/settings",
];

const STAFF = [
  "",
  "/complaints",
  "/appeals",
  "/offers",
  "/matches",
  "/verifications",
  "/authority",
  "/papers",
  "/signals",
  "/live-video",
  "/site-visits",
  "/corrections",
  "/approvals",
  "/data-requests",
  "/campaigns",
  "/pictures",
  "/disputed",
  "/land-record",
  "/orders",
  "/joined",
  "/people",
  "/professionals",
  "/rules",
  "/places",
  "/incidents",
  "/security-log",
  "/audit",
  "/switches",
];

/** Text, placeholders, names for screen readers, tooltips and picture texts, with every fold open. */
async function textsOf(page: Page) {
  await page.evaluate(() => {
    for (const fold of document.querySelectorAll("details")) fold.open = true;
  });
  await page.waitForLoadState("networkidle");
  return page.evaluate(() => {
    // What a page itself marks as English: a legal text that has no Hindi yet.
    const read = (element: Element) => !element.closest('[lang="en"], script, style, noscript');
    const texts = [document.title];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement!;
      // An option has no box of its own.
      const box = parent.closest("select") ?? parent;
      if (read(parent) && box.checkVisibility()) texts.push(node.textContent ?? "");
    }
    for (const element of document.querySelectorAll("[placeholder], [aria-label], [title], [alt]")) {
      if (!read(element) || !element.checkVisibility()) continue;
      for (const name of ["placeholder", "aria-label", "title", "alt"]) texts.push(element.getAttribute(name) ?? "");
    }
    return texts;
  });
}

async function english(page: Page, path: string): Promise<string[]> {
  await go(page, path);
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
  const found = new Set<string>();
  for (const text of await textsOf(page)) {
    const plain = NOT_WORDS.reduce((rest, pattern) => rest.replace(pattern, " "), text);
    if (englishWords(plain).some((word) => !NAMES.has(word))) found.add(text.trim().slice(0, 100));
  }
  return [...found].map((text) => `${path}: ${text}`);
}

async function staffSignIn(browser: Browser, number: string) {
  const context = await browser.newContext({ baseURL: process.env.E2E_URL });
  const page = await context.newPage();
  await go(page, "/en/sign-in?next=/en/account");
  await page.getByLabel(/mobile/i).fill(number);
  await page.getByRole("button", { name: /code/i }).click();
  await expect(page.getByLabel(/code/i)).toBeVisible();
  await page.getByLabel(/code/i).fill(await codeIn(page, number));
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL((url) => url.pathname === "/en/account");
  const state = await context.storageState();
  await context.close();
  return state;
}

let stop: () => Promise<void>;
let shared: (string | undefined)[];

test.beforeAll(async () => {
  test.setTimeout(180_000);
  shared = [process.env.E2E_URL, process.env.E2E_DATABASE];
  stop = await runStack(
    { DEMO_MARK: "on", GRIEVANCE_OFFICER: "नमूना अधिकारी", CARE_PHONE: "0000 000 000" },
    "test-results/stack-words.log",
  );
});

test.afterAll(async () => {
  // Other files of this worker go on with the shared stack.
  [process.env.E2E_URL, process.env.E2E_DATABASE] = shared;
  await stop?.();
});

test("no Hindi page shows English words", async ({ browser }) => {
  test.setTimeout(900_000);
  const reviewer = await staffSignIn(browser, PEOPLE.reviewer);
  const admin = await staffSignIn(browser, PEOPLE.admin);
  const faults: string[] = [];

  // Something to show on every page: a public house, a chat, a visit, a saved page and a report.
  const owner = await seller(browser, { slow: false, as: reviewer });
  const buyer = await newPerson(browser, "खरीदार", { slow: false });
  const { page } = buyer;
  await go(page, owner.propertyPath);
  await page.getByRole("button", { name: "सहेजें", exact: true }).click();
  await expect(page.getByRole("button", { name: "सहेजी हुई" })).toBeVisible();
  const chat = await contact(page, owner.propertyPath);
  await write(page, "कब आ सकते हैं?");
  await page.getByLabel("समय सुझाएँ").fill(`${daysAhead(3)}T11:00`);
  await page.getByRole("button", { name: "सुझाएँ", exact: true }).click();
  await expect(page.getByText("का इंतज़ार है", { exact: false })).toBeVisible();
  await go(page, `/hi/report?type=property&id=${owner.propertyPath.slice(-36)}`);
  await page.getByLabel("क्या हुआ, बताइए").fill("कीमत गलत लिखी है।");
  await page.getByRole("button", { name: "शिकायत भेजें" }).click();
  const receipt = page.getByText(/आपकी शिकायत का नंबर है/);
  await expect(receipt).toBeVisible();
  const report = /\d+/.exec(await receipt.innerText())![0];

  const visit = async (who: Page, paths: string[]) => {
    for (const path of paths) faults.push(...(await english(who, `/hi${path}`)));
  };

  const visitor = await (await browser.newContext({ baseURL: process.env.E2E_URL })).newPage();
  await visit(visitor, PUBLIC);
  const property = owner.propertyPath.replace("/hi", "");
  await visit(visitor, [property, `/report?type=property&id=${property.slice(-36)}`]);
  await go(visitor, `/hi${property}`);
  const parts = ["/seller/", "/locality/"].map((part) =>
    visitor.locator(`a[href*="${part}"]`).first().getAttribute("href"),
  );
  for (const href of await Promise.all(parts)) await visit(visitor, [href!.replace("/hi", "")]);
  // A project of the demonstration data, and the step where listing starts.
  await go(visitor, "/hi/projects");
  const project = (await visitor.locator("a[href*='/projects/']").first().getAttribute("href"))!;
  await visit(visitor, [project.replace("/hi", "")]);

  await visit(owner.page, ["/list", ...ACCOUNT.map((path) => `/account${path}`)]);
  await visit(owner.page, [owner.offerPath.replace("/hi", ""), chat.replace("/hi", ""), "/appeal"]);
  await visit(page, ["/account", "/account/saved", "/account/visits", "/account/reports"]);
  await visit(page, [`/account/reports/${report}`, chat.replace("/hi", ""), `/compare?ids=${property.slice(-36)}`]);

  const staff = await (await browser.newContext({ storageState: admin, baseURL: process.env.E2E_URL })).newPage();
  await visit(
    staff,
    STAFF.map((path) => `/staff${path}`),
  );
  await visit(staff, [`/staff/complaints/${report}`, `/staff/property/${property.slice(-36)}`]);

  expect(faults).toEqual([]);
  await close(owner, buyer, visitor, staff);
});
