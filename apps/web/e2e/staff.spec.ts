import { type Browser, expect, type Page, test } from "@playwright/test";
import { inspect } from "./inspect";
import { capture, giveAnswers, stateOf, type Who } from "./people";
import { forgetAddress } from "./stack";

const LANGUAGES = ["en", "hi"] as const;
const PATHS = [
  "/staff",
  "/staff/pictures",
  "/staff/disputed",
  "/staff/site-visits",
  "/staff/offers",
  "/staff/complaints",
  "/staff/joined",
  "/staff/papers",
  "/staff/signals",
  "/staff/land-record",
  "/staff/people",
  "/staff/professionals",
  "/staff/rules",
  "/staff/audit",
  "/staff/orders",
  "/staff/incidents",
  "/staff/security-log",
  "/staff/switches",
  "/staff/top",
];

for (const lang of LANGUAGES) {
  test(`admin screens, ${lang}`, async ({ browser, contextOptions, isMobile, viewport, userAgent }) => {
    test.setTimeout(150_000);
    const context = await browser.newContext({
      ...contextOptions,
      isMobile,
      viewport,
      userAgent,
      storageState: stateOf("admin"),
    });
    const page = await context.newPage();
    const faults: string[] = [];
    for (const path of PATHS) {
      faults.push(...(await inspect(page, `/${lang}${path}`)));
      if (process.env.PICTURES) {
        const name = `${lang}${path}`.replace(/\W+/g, "-");
        await page.screenshot({ path: `test-results/pictures/${isMobile ? "phone" : "desktop"}-${name}.png` });
      }
    }
    expect(faults).toEqual([]);
    await context.close();
  });
}

test("staff record an order and finish it", async ({ browser, contextOptions, isMobile, viewport, userAgent }) => {
  const context = await browser.newContext({
    ...contextOptions,
    isMobile,
    viewport,
    userAgent,
    storageState: stateOf("reviewer"),
  });
  const page = await context.newPage();
  await page.goto("/en/staff/orders");
  const reference = `Case ${Date.now()}`;
  await page.getByLabel("Name of the court or office").fill("District Court, Raipur");
  await page.getByLabel("Case or letter number").fill(reference);
  await page.getByLabel("About", { exact: true }).selectOption("other");
  await page.getByLabel("What it asks for").fill("Say whether this person has an account");
  await page.getByRole("button", { name: "Save the order" }).click();
  const order = page.getByRole("listitem").filter({ hasText: reference });
  await expect(order).toContainText("Act by");
  await order.getByLabel("What was done (recorded)").fill("Answered by letter");
  await order.getByRole("button", { name: "Information was given" }).click();
  await expect(order).toHaveCount(0);
  await page.getByLabel("Show finished orders too").check();
  await expect(order).toContainText("Answered by letter");
  await context.close();
});

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");
const paper = { name: "paper.pdf", mimeType: "application/pdf", buffer: PDF };
const digits = (count: number) =>
  Math.floor(Math.random() * 10 ** count)
    .toString()
    .padStart(count, "0");

async function staffPage(browser: Browser, who: Who, path: string): Promise<Page> {
  const context = await browser.newContext({ storageState: stateOf(who), baseURL: process.env.E2E_URL });
  const page = await context.newPage();
  await page.goto(path);
  return page;
}

/** A new owner, so that the identity check is waiting too. Ends with a house sent for checks. */
async function sendHouse(browser: Browser) {
  const context = await browser.newContext({ baseURL: process.env.E2E_URL });
  const page = await context.newPage();
  const phone = `9${digits(9)}`;
  const name = `Owner ${digits(6)}`;
  const house = digits(6);
  const address = `House ${house}, Canal road, Tatibandh, Raipur`;
  await forgetAddress();
  await page.goto("/en/sign-in?next=/en/account");
  await page.getByLabel(/mobile/i).fill(phone);
  await page.getByRole("button", { name: /code/i }).click();
  await expect(page.getByLabel(/code/i)).toBeVisible();
  const { text } = await (await page.request.get(`/v1/dev/last-text?to=${phone}`)).json();
  await page.getByLabel(/code/i).fill(/\b\d{6}\b/.exec(text)![0]);
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("I am 18 or over.").check();
  await page.getByRole("button", { name: "Create my account" }).click();
  await page.waitForURL((url) => url.pathname === "/en/account");

  await page.goto("/en/list");
  for (const choice of ["Sale", "House", "Owner"])
    await page.locator("main").getByText(choice, { exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("combobox", { name: /locality or village|इलाका या गाँव/i }).fill("tatiband");
  await page.getByRole("option", { name: /Tatibandh/ }).click();
  await page.getByLabel("Full address").fill(address);
  await page.getByLabel("PIN code").fill("492099");
  const latitude = page.getByLabel("Latitude");
  await latitude.fill((Number(await latitude.inputValue()) + 0.001 + Math.random() * 0.008).toFixed(6));
  await page.getByRole("button", { name: "The pin is on the property" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("House or building number").fill(house);
  await page.getByLabel("Street or lane").fill("Canal road");
  await page.getByLabel("Area", { exact: true }).fill(String(800 + Math.floor(Math.random() * 4000)));
  await page.getByLabel("Bedrooms").fill("3");
  await page.getByLabel(/show the exact place to everybody/).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL(/\/en\/account\/offers\/[0-9a-f-]{36}$/);

  await page.getByLabel("Price", { exact: true }).fill("45 lakh");
  await page.getByLabel("Description").fill("Three rooms, a small garden and a covered parking place.");
  await giveAnswers(page, "No", "Yes");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  // Pictures that nobody else has, so the check for copied photos stays quiet.
  const made = await page.evaluate(() =>
    [0, 1, 2].map(() => {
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
      return canvas.toDataURL("image/jpeg", 0.8).split(",")[1]!;
    }),
  );
  await page.getByLabel("Choose a file").setInputFiles(paper);
  await page.getByLabel("Ownership papers").setInputFiles(paper);
  await page.getByLabel("Choose files").setInputFiles(
    made.map((data, index) => ({
      name: `photo-${index}.jpg`,
      mimeType: "image/jpeg",
      buffer: Buffer.from(data, "base64"),
    })),
  );
  const send = page.getByRole("button", { name: "Send for checks" });
  await expect(send).toBeEnabled({ timeout: 30_000 });
  await send.click();
  // Photos say "Being checked" too, before anything is sent.
  await expect(send).toHaveCount(0);
  await expect(page.getByText("Being checked").first()).toBeVisible();
  return { page, name, address };
}

test("a full day: identity, title, photos, a report and an appeal by another reviewer", async ({ browser }) => {
  test.setTimeout(240_000);
  const owner = await sendHouse(browser);
  await capture(owner.page);

  const reviewer = await staffPage(browser, "reviewer", "/en/staff/verifications");
  const identity = reviewer.getByRole("listitem").filter({ hasText: owner.name });
  await identity.getByRole("button", { name: "Take this case" }).click();
  await expect(identity).toContainText("You have this case");
  await expect(identity.getByLabel("Ends on")).not.toHaveValue("");
  await identity.getByLabel("Reason", { exact: true }).fill("The name matches the card.");
  await identity.getByRole("button", { name: "Pass", exact: true }).click();
  await expect(identity).toHaveCount(0);

  await reviewer.goto("/en/staff/authority");
  const title = reviewer.getByRole("listitem").filter({ hasText: owner.address });
  const workspace = (await title.getByRole("link", { name: "Open the property" }).getAttribute("href"))!;
  // The listing is beside the paper, so both are decided at once when its photos are ready.
  const both = title.getByRole("button", { name: "Pass and approve the listing" });
  await expect(async () => {
    await reviewer.reload();
    await expect(both).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 60_000 });
  await title.getByLabel("Reason", { exact: true }).fill("The name and the address match the deed.");
  await both.click();
  await expect(title).toHaveCount(0);
  await expect(owner.page.getByText("Everyone can see this offer.")).toBeVisible({ timeout: 60_000 });

  await reviewer.goto(workspace);
  const photo = reviewer.getByRole("listitem").filter({ hasText: "Act on this file" }).last();
  await photo.getByText("Act on this file").click();
  await photo.getByText("Hide it", { exact: true }).click();
  await photo.getByLabel("Reason").selectOption("unsuitable");
  await expect(photo).toContainText("One of your photos was hidden.");
  await photo.getByRole("button", { name: "Confirm" }).click();
  await expect(reviewer.locator("main")).toContainText("Hidden by our staff");

  const buyer = await staffPage(browser, "buyer", workspace.replace("/staff/property/", "/property/"));
  await buyer.getByRole("link", { name: "Report this property" }).first().click();
  await buyer.getByLabel("What is wrong?").selectOption("wrong_details");
  await buyer.getByLabel("Tell us what happened").fill("The size on the page is not the real size.");
  await buyer.getByRole("button", { name: "Send the report" }).click();
  const number = /\d+/.exec(await buyer.getByText(/Your report number is/).innerText())![0];

  await reviewer.reload();
  const report = reviewer.getByRole("listitem").filter({ hasText: "The size on the page is not the real size." });
  await report.getByRole("button", { name: "Answer this report" }).click();
  await report.getByLabel("Reason", { exact: true }).fill("The papers show the same size.");
  await report.getByRole("button", { name: "The report is not right" }).click();
  await expect(report.getByText("Not agreed", { exact: true }).first()).toBeVisible();

  await buyer.goto(`/en/account/reports/${number}`);
  await buyer.getByLabel("Tell a different reviewer why").fill("I measured the rooms myself.");
  await buyer.getByRole("button", { name: "Appeal" }).click();
  await expect(buyer.getByLabel("Tell a different reviewer why")).toHaveCount(0);

  await reviewer.goto("/en/staff/appeals");
  const own = reviewer.getByRole("listitem").filter({ hasText: "I measured the rooms myself." }).last();
  await expect(own).toContainText("somebody else must decide");
  const second = await staffPage(browser, "secondReviewer", "/en/staff/appeals");
  const appeal = second.getByRole("listitem").filter({ hasText: "I measured the rooms myself." }).last();
  await appeal.getByLabel("Reason", { exact: true }).fill("The measurement does not change the papers.");
  await appeal.getByRole("button", { name: "Keep the decision" }).click();
  await expect(appeal).toHaveCount(0);

  for (const page of [owner.page, buyer, reviewer, second]) await page.context().close();
});
