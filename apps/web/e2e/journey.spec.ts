import { type Browser, expect, type Page, test } from "@playwright/test";
import { inspect } from "./inspect";
import { approve, giveAnswers, stateOf, type Who } from "./people";

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");
const paper = { name: "paper.pdf", mimeType: "application/pdf", buffer: PDF };

test.use({
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});
test.describe.configure({ mode: "serial" });

const open = async (browser: Browser, who: Who, path: string): Promise<Page> => {
  const context = await browser.newContext({
    storageState: stateOf(who),
    baseURL: process.env.E2E_URL,
    timezoneId: "Asia/Kolkata",
  });
  const page = await context.newPage();
  page.on("console", (message) => message.type() === "error" && console.error(`CLIENT ${who}: ${message.text()}`));
  await page.addLocatorHandler(page.locator("dialog.own-ask"), (box) => box.locator("[value=yes]").click());
  await page.goto(path);
  return page;
};

/** Pictures that nobody else has, so the check for copied photos stays quiet. */
const pictures = (page: Page) =>
  page.evaluate(async () => {
    const made: string[] = [];
    for (let index = 0; index < 3; index++) {
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 900;
      const pen = canvas.getContext("2d")!;
      for (let x = 0; x < 12; x++) {
        for (let y = 0; y < 9; y++) {
          pen.fillStyle = `hsl(${Math.random() * 360} 60% ${20 + Math.random() * 60}%)`;
          pen.fillRect(x * 100, y * 100, 100, 100);
        }
      }
      made.push(canvas.toDataURL("image/jpeg", 0.8).split(",")[1]!);
    }
    return made;
  });

const address = `House ${Math.floor(Math.random() * 9000) + 100}, Test lane, Tatibandh, Raipur`;
let offerPath = "";
let propertyPath = "";
let chatPath = "";

test("an owner lists a house and it becomes public after the checks", async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await open(browser, "owner", "/en/list");
  await owner.locator("main").getByText("Sale", { exact: true }).click();
  await owner.locator("main").getByText("House", { exact: true }).click();
  await owner.locator("main").getByText("Owner", { exact: true }).click();
  await owner.getByRole("button", { name: "Continue" }).click();
  await expect(owner.getByRole("heading", { name: "Where is it?" })).toBeFocused();

  await owner.getByRole("combobox", { name: /locality or village|इलाका या गाँव/i }).fill("tatiband");
  await owner.getByRole("option", { name: /Tatibandh/ }).click();
  await owner.getByLabel("Full address").fill(address);
  await owner.getByLabel("PIN code").fill("492099");
  // What was typed survives a refresh.
  await owner.reload();
  await expect(owner.getByLabel("Full address")).toHaveValue(address);
  // The pin is not kept, so it is placed after the reload.
  const latitude = owner.getByLabel("Latitude");
  await latitude.fill(String(Number(await latitude.inputValue()) + 0.001));
  await owner.getByRole("button", { name: "The pin is on the property" }).click();
  await owner.getByRole("button", { name: "Continue" }).click();

  await owner.getByLabel("House or building number").fill(String(Math.floor(Math.random() * 1e6)));
  await owner.getByLabel("Street or lane").fill("Test lane");
  await owner.getByLabel("Area", { exact: true }).fill("1,350");
  await owner.getByLabel("Bedrooms").fill("3");
  await owner.getByLabel(/show the exact place to everybody/).check();
  await owner.getByRole("button", { name: "Continue" }).click();
  await owner.waitForURL(/\/en\/account\/offers\/[0-9a-f-]{36}$/);
  offerPath = new URL(owner.url()).pathname;

  const send = owner.getByRole("button", { name: "Send for checks" });
  await expect(send).toBeDisabled();
  await owner.getByLabel("Price", { exact: true }).fill("41.5 lakh");
  await expect(owner.getByText("₹41,50,000")).toBeVisible();
  await owner.getByLabel("Description").fill("Three rooms, a small garden and a covered parking place.");
  await expect(owner.getByRole("link", { name: "Answers about ownership" })).toBeVisible();
  // One answer of the four is not enough to save.
  const loan = owner.getByRole("group", { name: "Is a loan open on this property?" });
  await loan.getByRole("radio", { name: "Yes" }).check();
  await expect(owner.getByText("Not saved until you correct: Ownership")).toBeVisible();
  await giveAnswers(owner, "No", "Yes");
  await loan.getByRole("radio", { name: "Yes" }).check();
  await owner.getByRole("button", { name: "Save", exact: true }).click();
  await expect(owner.getByText("Saved.", { exact: true })).toBeVisible();

  const files = (await pictures(owner)).map((data, index) => ({
    name: `photo-${index}.jpg`,
    mimeType: "image/jpeg",
    buffer: Buffer.from(data, "base64"),
  }));
  await owner.getByLabel("Choose files").setInputFiles(files);
  await owner.getByLabel("Ownership papers").setInputFiles(paper);
  await expect(send).toBeEnabled({ timeout: 25_000 });
  await send.click();
  // Photos say "Being checked" too, before anything is sent.
  await expect(send).toHaveCount(0);
  await expect(owner.getByText("Being checked").first()).toBeVisible();

  const reviewer = await open(browser, "reviewer", "/en/staff/authority");
  const row = reviewer.getByRole("listitem").filter({ hasText: address });
  const link = row.getByRole("link", { name: /Open the paper/ });
  await expect(async () => {
    if (!(await link.isVisible())) await row.getByRole("button", { name: "Ask to see the paper" }).click();
    await expect(link).toBeVisible({ timeout: 1000 });
  }).toPass();
  const file = await reviewer.request.get((await link.getAttribute("href"))!);
  expect(await file.body()).toEqual(PDF);
  await row.getByLabel("Reason").fill("The name and the address match the deed.");
  await row.getByRole("button", { name: "Pass", exact: true }).click();
  await expect(row).toHaveCount(0);

  await approve(owner);
  await expect(owner.getByText("Everyone can see this offer.")).toBeVisible({ timeout: 40_000 });
  await owner.getByRole("link", { name: "Open the public page" }).click();
  await owner.waitForURL(/\/en\/property\//);
  propertyPath = new URL(owner.url()).pathname;
  await expect(owner.locator("main")).toContainText("₹41.5 lakh");
  const said = owner.locator("dl > div");
  await expect(said.filter({ hasText: "A loan is open on it" })).toContainText("Yes");
  await expect(said.filter({ hasText: "A court case or dispute is open" })).toContainText("No");
  await expect(owner.getByText("We have not checked these answers.")).toBeVisible();
  await owner.context().close();
  await reviewer.context().close();
});

test("the same house again joins the same page", async ({ browser }) => {
  const broker = await open(browser, "broker", propertyPath);
  const id = propertyPath.slice(-36);
  const answer = await broker.evaluate(async (propertyId) => {
    const reply = await fetch("/v1/offers", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
      body: JSON.stringify({ intent: "sale", sellerRole: "broker", publicPlace: "1", propertyId }),
    });
    return { status: reply.status, body: await reply.json() };
  }, id);
  expect(answer.status).toBe(201);
  await broker.goto(`/en/account/offers/${answer.body.id}`);
  await expect(broker.locator("main")).toContainText(address);
  await broker.context().close();
});

test("a buyer contacts the seller, both chat, call and agree on a visit", async ({ browser }) => {
  test.setTimeout(120_000);
  const buyer = await open(browser, "buyer", propertyPath);
  await buyer.getByRole("button", { name: "Contact" }).first().click();
  await buyer.getByRole("button", { name: "Send", exact: true }).click();
  await buyer.waitForURL(/\/account\/messages\//);
  chatPath = new URL(buyer.url()).pathname;
  await expect(buyer.getByText(/Is this still available/)).toBeVisible();

  const owner = await open(browser, "owner", "/en/account/messages");
  await owner.locator(`a[href="${chatPath}"]`).click();
  const bubble = (page: Page, text: string) => page.getByRole("list").getByText(text);
  await expect(bubble(owner, "Is this still available")).toBeVisible();
  await owner.getByLabel("Message", { exact: true }).fill("Yes. Come and see it.");
  await owner.keyboard.press("Enter");
  await expect(bubble(buyer, "Yes. Come and see it.")).toBeVisible();

  // Written without a connection: kept, sent once, and shown once.
  await buyer.context().setOffline(true);
  await buyer.getByLabel("Message", { exact: true }).fill("Is Sunday morning fine?");
  await buyer.keyboard.press("Enter");
  await buyer.waitForTimeout(500);
  await buyer.context().setOffline(false);
  await expect(bubble(owner, "Is Sunday morning fine?")).toBeVisible({ timeout: 30_000 });
  await expect(bubble(buyer, "Is Sunday morning fine?")).toHaveCount(1);
  await buyer.reload();
  await expect(bubble(buyer, "Is Sunday morning fine?")).toHaveCount(1);

  // A paper sent in the chat opens for the other person.
  await owner.locator("summary", { hasText: "Send a photo or paper" }).click();
  await owner.getByLabel("Choose a file").setInputFiles({ ...paper, name: "tax receipt.pdf" });
  await expect(bubble(buyer, "tax receipt.pdf")).toBeVisible();
  await expect(buyer.getByText(/Papers and pictures can be forged/)).toBeVisible();
  const opened = buyer.getByRole("link", { name: "Open the file" });
  await expect(async () => {
    if (!(await opened.isVisible())) await buyer.getByRole("button", { name: "Get the file" }).click();
    await expect(opened).toBeVisible({ timeout: 1000 });
  }).toPass();
  const file = await buyer.request.get((await opened.getAttribute("href"))!);
  expect(await file.body()).toEqual(PDF);

  // A call needs the other person's permission first.
  await expect(buyer.getByRole("button", { name: "Video call" })).toHaveCount(0);
  await owner.getByLabel(/may call me here/).click();
  await expect(owner.getByLabel(/may call me here/)).toBeChecked();
  await expect(buyer.getByRole("button", { name: "Video call" })).toBeVisible();
  // Both agreed, so quiet hours do not stop a test that runs at night.
  await buyer.getByLabel(/may call me here/).click();
  await expect(buyer.getByLabel(/may call me here/)).toBeChecked();
  await buyer.getByRole("button", { name: "Video call" }).click();
  await owner.getByRole("button", { name: "Answer" }).click();
  for (const page of [buyer, owner]) {
    await expect(page.getByText(/On a call with/)).toBeVisible();
    const picture = page.locator("video").first();
    await expect.poll(() => picture.evaluate((node: HTMLVideoElement) => node.videoWidth)).toBeGreaterThan(0);
  }
  await owner.getByRole("button", { name: "End the call" }).click();
  await expect(buyer.getByText(/On a call with/)).toHaveCount(0);

  const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  await buyer.getByLabel("Suggest a time").fill(`${day}T11:00`);
  await buyer.getByRole("button", { name: "Suggest" }).click();
  await owner.getByRole("button", { name: "Accept" }).click();
  await expect(buyer.getByText("Confirmed", { exact: true })).toBeVisible();
  await buyer.getByRole("button", { name: "Tell someone you trust" }).click();
  const shared = await buyer.locator("a[href*='/shared-visit/']").getAttribute("href");
  const friend = await browser.newPage();
  await friend.goto(shared!);
  await expect(friend.locator("main")).toContainText(address);
  await friend.close();
  await owner.context().close();
  await buyer.context().close();
});

test("a warned message is reported, read by a reviewer with a reason, and decided", async ({ browser }) => {
  const owner = await open(browser, "owner", chatPath);
  await owner.getByLabel("Message", { exact: true }).fill("Pay Rs 5000 token advance by UPI before the visit");
  await owner.keyboard.press("Enter");
  const buyer = await open(browser, "buyer", chatPath);
  await buyer.getByRole("link", { name: "Report this message" }).last().click();
  await buyer.getByLabel("Tell us what happened").fill("They want money before I have seen the house.");
  await buyer.getByRole("button", { name: "Send the report" }).click();
  const answer = await buyer.getByText(/Your report number is/).innerText();
  const number = /\d+/.exec(answer)![0];

  const reviewer = await open(browser, "reviewer", `/en/staff/complaints/${number}`);
  await expect(reviewer.locator("main")).toContainText("They want money before");
  await expect(reviewer.locator("main")).not.toContainText("Pay Rs 5000");
  await reviewer.getByLabel(/Why you need to read it/).fill("The report is about this chat.");
  await reviewer.getByRole("button", { name: "Open for 30 minutes" }).click();
  await expect(reviewer.locator("main")).toContainText("Pay Rs 5000");
  await reviewer.getByLabel("The reporter reads this").fill("Thank you. We are looking at the chat now.");
  await reviewer.getByRole("button", { name: "Send the answer" }).click();
  await expect(reviewer.getByRole("listitem").filter({ hasText: "We are looking at the chat" })).toBeVisible();
  await reviewer.getByLabel("Reason", { exact: true }).last().fill("They asked for money before a visit.");
  await reviewer.getByRole("button", { name: "The report is right" }).click();
  await expect(reviewer.getByText("Agreed", { exact: true })).toBeVisible();

  await buyer.goto(`/en/account/reports/${number}`);
  await expect(buyer.locator("main")).toContainText("We are looking at the chat now");
  await expect(buyer.locator("main")).toContainText("Agreed");
  for (const page of [owner, buyer, reviewer]) await page.context().close();
});

test("the seller adds a checklist paper and asks for a correction, and staff decide both", async ({ browser }) => {
  const owner = await open(browser, "owner", offerPath);
  const receipt = owner.getByRole("listitem").filter({ hasText: "Latest property tax receipt" });
  await receipt.getByText("Add this paper").click();
  await receipt.getByLabel("Latest property tax receipt").setInputFiles(paper);
  await expect(receipt.getByText("Waiting", { exact: true })).toBeVisible();
  await owner.getByText("Correct the address, pin or area").click();
  await owner.getByLabel("Area in square feet").fill("1400");
  await owner.getByLabel("Why is it wrong now?").fill("Measured again with a surveyor.");
  await owner.getByRole("button", { name: "Ask for the correction" }).click();
  await expect(owner.getByText("Sent. We tell you the decision.")).toBeVisible();

  const reviewer = await open(browser, "reviewer", "/en/staff/papers");
  for (const [page, reason] of [
    ["papers", "Receipt of this year in the owner's name."],
    ["corrections", "The survey sheet shows this area."],
  ] as const) {
    await reviewer.goto(`/en/staff/${page}`);
    const row = reviewer.getByRole("listitem").filter({ hasText: address });
    await row.getByLabel("Reason", { exact: true }).fill(reason);
    await row.getByRole("button", { name: "Pass", exact: true }).click();
    await expect(row).toHaveCount(0);
  }
  await owner.goto(propertyPath);
  await expect(owner.locator("main")).toContainText("1,400 sq ft");
  await expect(owner.getByText(/1 of 4 reviewed/)).toBeVisible();
  for (const page of [owner, reviewer]) await page.context().close();
});

test("the offer, chat and property pages work in both languages on a small phone", async ({ browser }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({
    storageState: stateOf("owner"),
    baseURL: process.env.E2E_URL,
    viewport: { width: 320, height: 640 },
  });
  const page = await context.newPage();
  const faults: string[] = [];
  for (const path of [offerPath, chatPath, propertyPath]) {
    for (const lang of ["en", "hi"]) faults.push(...(await inspect(page, path.replace("/en/", `/${lang}/`))));
  }
  expect(faults).toEqual([]);
  await context.close();
});

test("members cannot open the staff pages or another person's offer", async ({ browser }) => {
  const buyer = await open(browser, "buyer", "/en/staff");
  await expect(buyer.locator("main")).not.toContainText("Waiting since");
  await expect(buyer.locator("main").getByRole("alert").filter({ hasText: /./ })).toBeVisible();
  await buyer.goto(offerPath);
  await expect(buyer.locator("main").getByRole("alert").filter({ hasText: /./ })).toBeVisible();
  await expect(buyer.locator("main")).not.toContainText(address);
  await buyer.context().close();
});

test("the owner closes the offer and the page says so", async ({ browser }) => {
  const owner = await open(browser, "owner", offerPath);
  await owner.getByRole("button", { name: "It is sold" }).click();
  await owner.getByRole("button", { name: "Close the offer" }).click();
  await expect(owner.getByRole("button", { name: "Open it again" })).toBeVisible();
  await owner.goto(propertyPath);
  await expect(owner.getByRole("button", { name: "Contact" })).toHaveCount(0);
  await owner.context().close();
});
