import { type Browser, expect, type Page, test } from "@playwright/test";
import { close, codeIn, contact, daysAhead, fits, go, newPerson, phone, see, seller, staffPage, write } from "./people";
import { endFreshCheck } from "./stack";

/** Those who come to look, to complain or to leave, in Hindi on a small phone with a slow network. */

test.use({ actionTimeout: 45_000 });

const said = (page: Page, text: string) => page.getByRole("list").getByText(text);

/** The person who asked suggests a time, and the seller takes it. */
async function agreeOnVisit(asker: Page, owner: Page) {
  await asker.getByLabel("समय सुझाएँ").fill(`${daysAhead(3)}T11:00`);
  await asker.getByRole("button", { name: "सुझाएँ", exact: true }).click();
  await owner.getByRole("button", { name: "स्वीकार करें", exact: true }).click();
  await see(asker.getByText("पक्की", { exact: true })).toBeVisible();
}

async function chatOfSeller(owner: Page, chatPath: string) {
  await go(owner, "/hi/account/messages");
  await fits(owner);
  await owner.locator(`a[href="${chatPath}"]`).click();
}

async function gone(browser: Browser, propertyPath: string) {
  const visitor = await phone(browser);
  await go(visitor, propertyPath);
  await see(visitor.getByText("यह संपत्ति अब उपलब्ध नहीं है।")).toBeVisible();
  await expect(visitor.getByRole("button", { name: /^संपर्क करें/ })).toHaveCount(0);
  await fits(visitor);
  await close(visitor);
}

test("a tenant finds a flat, talks, agrees on a visit and it is let", async ({ browser }) => {
  test.setTimeout(480_000);
  const owner = await seller(browser, { kind: "flat", intent: "rent" });
  const tenant = await newPerson(browser, "किरायेदार");
  const { page } = tenant;

  await go(page, `/hi/search?intent=rent&minPrice=${owner.rent}&maxPrice=${owner.rent}`);
  await fits(page);
  const card = page.locator("article").filter({ hasText: owner.address });
  await card.locator("a[href*='/property/']").first().click();
  await page.waitForURL(/\/hi\/property\//);
  await fits(page);

  const chatPath = await contact(page, owner.propertyPath);
  await see(said(page, "क्या यह अभी उपलब्ध है?")).toBeVisible();
  await chatOfSeller(owner.page, chatPath);
  await write(owner.page, "हाँ, आकर देख लीजिए।");
  await see(said(page, "हाँ, आकर देख लीजिए।")).toBeVisible();
  await agreeOnVisit(page, owner.page);
  await see(page.getByText("फ़्लैट या दरवाज़ा नंबर:")).toBeVisible();
  await fits(page);

  await go(owner.page, owner.offerPath);
  await owner.page.getByRole("button", { name: "किराए पर दे दी" }).click();
  await owner.page.getByRole("button", { name: "प्रस्ताव बंद करें" }).click();
  await see(owner.page.getByRole("button", { name: "फिर खोलें" })).toBeVisible();
  await gone(browser, owner.propertyPath);
  await close(owner, tenant);
});

test("a buyer saves a house, talks, plans a visit and tells a friend", async ({ browser }) => {
  test.setTimeout(480_000);
  const owner = await seller(browser);
  const buyer = await newPerson(browser, "खरीदार");
  const { page } = buyer;

  await go(page, owner.propertyPath);
  await page.getByRole("button", { name: "सहेजें", exact: true }).click();
  await see(page.getByRole("button", { name: "सहेजी हुई" })).toBeVisible();
  await go(page, "/hi/account/saved");
  await see(page.locator("main")).toContainText(owner.address);
  await fits(page);

  const chatPath = await contact(page, owner.propertyPath);
  await chatOfSeller(owner.page, chatPath);
  await write(owner.page, "रविवार को आ सकते हैं।");
  await see(said(page, "रविवार को आ सकते हैं।")).toBeVisible();
  await agreeOnVisit(page, owner.page);
  await page.getByRole("button", { name: "किसी भरोसेमंद को बताएँ" }).click();
  const shared = (await page.locator("a[href*='/shared-visit/']").getAttribute("href"))!;
  const friend = await phone(browser);
  await go(friend, shared);
  await see(friend.locator("main")).toContainText(owner.address);
  await fits(friend);

  await go(page, "/hi/account/visits");
  await see(page.locator("main")).toContainText(owner.address);
  await fits(page);
  await go(page, chatPath);
  await page.getByRole("button", { name: "रद्द करें", exact: true }).click({ delay: 750 });
  await see(page.getByText("पक्की", { exact: true })).toHaveCount(0);
  await go(page, "/hi/account/saved");
  await page.getByRole("button", { name: `हटाएँ ${owner.address}` }).click();
  await see(page.getByText("किसी संपत्ति को यहाँ रखने के लिए", { exact: false })).toBeVisible();
  await close(owner, buyer, friend);
});

test("a visitor without an account complains and follows the answer", async ({ browser }) => {
  test.setTimeout(480_000);
  const owner = await seller(browser);
  const page = await phone(browser);
  await go(page, owner.propertyPath);
  await page.getByRole("link", { name: "इस संपत्ति की शिकायत करें" }).first().click();
  await page.waitForLoadState("networkidle");
  await page.getByLabel("क्या हुआ, बताइए").fill("फ़ोटो वाला मकान इस पते पर नहीं है।");
  await fits(page);
  await page.getByRole("button", { name: "शिकायत भेजें" }).click();
  const receipt = page.getByText(/आपकी शिकायत का नंबर है/);
  await see(receipt).toBeVisible();
  const number = /\d+/.exec(await receipt.innerText())![0];
  const code = await page.locator("code").innerText();
  await fits(page);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "प्रति सहेजें" }).click();
  expect((await download).suggestedFilename()).toBe(`report-${number}.txt`);

  const follow = async () => {
    await go(page, "/hi/report");
    await page.getByLabel("शिकायत नंबर").fill(number);
    await page.getByLabel("कोड", { exact: true }).fill(code);
    await page.getByRole("button", { name: "देखें", exact: true }).click();
  };
  await follow();
  await page.getByLabel("कुछ और जोड़ें").fill("आज फिर वहाँ गया था।");
  await page.getByRole("button", { name: "शिकायत में जोड़ें" }).click();
  await see(page.getByRole("listitem").filter({ hasText: "आज फिर वहाँ गया था।" })).toBeVisible();

  const reviewer = await staffPage(browser, `/en/staff/complaints/${number}`);
  await reviewer.getByLabel("The reporter reads this").fill("हमने कागज़ देखे। पता सही है।");
  await reviewer.getByRole("button", { name: "Send the answer" }).click();
  await see(reviewer.getByRole("listitem").filter({ hasText: "पता सही है" })).toBeVisible();
  await reviewer.getByLabel("Reason", { exact: true }).last().fill("पते और कागज़ में फ़र्क नहीं है।");
  await reviewer.getByRole("button", { name: "The report is not right" }).click();
  await see(reviewer.getByText("Not agreed", { exact: true })).toBeVisible();

  await follow();
  await see(page.locator("main")).toContainText("पता सही है");
  await see(page.locator("main")).toContainText("शिकायत सही नहीं");
  await fits(page);
  await close(owner, page, reviewer);
});

test("a person takes a copy of their data and leaves", async ({ browser }) => {
  test.setTimeout(480_000);
  const owner = await seller(browser);
  const { page } = owner;
  await go(page, "/hi/account/settings");
  await fits(page);
  await page.getByRole("button", { name: "प्रति माँगें" }).click();
  const download = page.getByRole("button", { name: "प्रति डाउनलोड करें" });
  await expect(download).toBeVisible({ timeout: 90_000 });
  const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
  expect(file.suggestedFilename()).toBe("my-data.json");

  await go(page, "/hi/account/settings");
  await page.getByLabel("क्या मिटेगा और क्या रहेगा, मैंने पढ़ लिया है।").check();
  await endFreshCheck(page);
  await page.getByRole("button", { name: "मेरा खाता मिटाएँ" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "मुझे कोड भेजें" }).click();
  await see(dialog.getByLabel("कोड", { exact: true })).toBeVisible();
  await dialog.getByLabel("कोड", { exact: true }).fill(await codeIn(page, owner.phone));
  await fits(page);
  await dialog.getByRole("button", { name: "पुष्टि करें", exact: true }).click();
  await see(page.getByText("आपका खाता इस समय मिटेगा:")).toBeVisible();
  // No other seller is left, so nothing of the page stays.
  const visitor = await phone(browser);
  await go(visitor, owner.propertyPath);
  await see(visitor.getByRole("heading", { name: "यह पेज मौजूद नहीं है" })).toBeVisible();
  await close(owner, visitor);
});
