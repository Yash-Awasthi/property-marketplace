import { type Browser, expect, type Page, test } from "@playwright/test";
import { approve, exactly, stateOf } from "./people";

/** A brand-new owner, broker and builder, each from sign-up to public, in Hindi on a phone. */

const PHONE = { viewport: { width: 375, height: 740 }, hasTouch: true };
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");
const paper = { name: "paper.pdf", mimeType: "application/pdf", buffer: PDF };

const digits = (count: number) =>
  Math.floor(Math.random() * 10 ** count)
    .toString()
    .padStart(count, "0");

interface Person {
  page: Page;
  phone: string;
  name: string;
}

async function newPerson(browser: Browser, role: string): Promise<Person> {
  const context = await browser.newContext({ baseURL: process.env.E2E_URL, ...PHONE });
  const page = await context.newPage();
  const phone = `9${digits(9)}`;
  const name = `${role} ${digits(6)}`;
  await page.goto("/hi/sign-in?next=/hi/account");
  await page.getByLabel(/मोबाइल/).fill(phone);
  await page.getByRole("button", { name: "कोड भेजें" }).click();
  await expect(page.getByLabel("6 अंकों का कोड")).toBeVisible();
  const { text } = await (await page.request.get(`/v1/dev/last-text?to=${phone}`)).json();
  await page.getByLabel("6 अंकों का कोड").fill(/\b\d{6}\b/.exec(text)![0]);
  await page.getByRole("button", { name: "आगे बढ़ें" }).click();
  await page.getByLabel("आपका नाम").fill(name);
  await page.getByLabel("मेरी उम्र 18 साल या अधिक है।").check();
  await page.getByRole("button", { name: "मेरा खाता बनाएँ" }).click();
  await page.waitForURL((url) => url.pathname === "/hi/account");
  return { page, phone, name };
}

/** Lists a house and returns its address. Pin and size differ each time, so no two look alike. */
async function list(page: Page, role: string): Promise<string> {
  const house = digits(6);
  const address = `मकान ${house}, नहर रोड, टाटीबंध, रायपुर`;
  await page.goto("/hi/list");
  for (const choice of ["बिक्री", "मकान", role]) await page.locator("main").getByText(choice, { exact: true }).click();
  await page.getByRole("button", { name: "आगे बढ़ें" }).click();
  await page.getByRole("combobox", { name: /locality or village|मोहल्ला/i }).pressSequentially("टाटीबंध");
  await page.getByRole("option", { name: /टाटीबंध/ }).click();
  await page.getByLabel("पूरा पता").fill(address);
  await page.getByLabel("पिन कोड").fill("492099");
  const latitude = page.getByLabel("अक्षांश");
  const moved = Number(await latitude.inputValue()) + 0.001 + Math.random() * 0.008;
  await latitude.fill(moved.toFixed(6));
  await page.getByRole("button", { name: "निशान संपत्ति पर है" }).click();
  await page.getByRole("button", { name: "आगे बढ़ें" }).click();
  await page.getByLabel("मकान या इमारत नंबर").fill(house);
  await page.getByLabel("सड़क या गली").fill("नहर रोड");
  await page.getByLabel("क्षेत्रफल", { exact: true }).fill(String(800 + Math.floor(Math.random() * 4000)));
  await page.getByLabel("बेडरूम").fill("3");
  await page.getByLabel(/ठीक जगह सबको दिखाएँ/).check();
  await page.getByRole("button", { name: "आगे बढ़ें" }).click();
  await page.waitForURL(/\/hi\/account\/offers\/[0-9a-f-]{36}$/);
  return address;
}

/** Pictures that nobody else has, so the check for copied photos stays quiet. */
async function addPhotos(page: Page) {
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
  await page.getByLabel("फ़ाइलें चुनें").setInputFiles(
    made.map((data, index) => ({
      name: `photo-${index}.jpg`,
      mimeType: "image/jpeg",
      buffer: Buffer.from(data, "base64"),
    })),
  );
}

async function giveTerms(page: Page) {
  await page.getByLabel("कीमत", { exact: true }).fill("45 लाख");
  // Only a broker is asked for it.
  const brokerage = page.getByLabel("ग्राहक से ब्रोकरेज");
  if (await brokerage.isVisible()) await brokerage.fill("0");
  await page.getByLabel("विवरण", { exact: true }).fill("तीन कमरे, छोटा बगीचा और ढकी हुई पार्किंग।");
  await page.getByRole("radio", { name: "नहीं", exact: true }).check();
  await page.getByRole("button", { name: "सहेजें", exact: true }).click();
  await expect(page.getByText("सहेजा गया।", { exact: true })).toBeVisible();
}

/** Without a reload: what was sent is enough for the button to open. */
async function send(page: Page) {
  const button = page.getByRole("button", { name: "जाँच के लिए भेजें" });
  await expect(button).toBeEnabled({ timeout: 30_000 });
  await button.click();
  await expect(page.getByText("जाँच चल रही है").first()).toBeVisible();
}

/** A reviewer passes one waiting check, found by what only its row says. */
async function pass(browser: Browser, queue: "verifications" | "authority", words: string[], endsOn?: string) {
  const context = await browser.newContext({ storageState: stateOf("reviewer"), baseURL: process.env.E2E_URL });
  const page = await context.newPage();
  await page.goto(`/en/staff/${queue}`);
  let row = page.getByRole("listitem");
  for (const text of words) row = row.filter({ hasText: exactly(text) });
  if (endsOn) await row.getByLabel("Ends on").fill(endsOn);
  await row.getByLabel("Reason", { exact: true }).fill("The paper matches what was said.");
  await row.getByRole("button", { name: "Pass", exact: true }).click();
  await expect(row).toHaveCount(0);
  await context.close();
}

const nextYear = () => new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);

async function becomesPublic(page: Page) {
  await approve(page);
  await expect(page.getByText("यह प्रस्ताव सबको दिख रहा है।")).toBeVisible({ timeout: 60_000 });
}

test("a new owner goes from sign-up to public", async ({ browser }) => {
  test.setTimeout(150_000);
  const { page, name } = await newPerson(browser, "Owner");
  const address = await list(page, "मालिक");

  // An amount that cannot be read stops saving, and the field is named.
  const price = page.getByLabel("कीमत", { exact: true });
  await price.fill("बहुत");
  await expect(page.getByRole("button", { name: "सहेजें", exact: true })).toBeDisabled();
  await expect(page.getByText(/इन्हें ठीक किए बिना सहेजा नहीं जाएगा:.*कीमत/)).toBeVisible();

  await giveTerms(page);
  await page.getByLabel("फ़ाइल चुनें").setInputFiles(paper);
  await page.getByLabel("मालिकाना कागज़").setInputFiles(paper);
  await addPhotos(page);

  await page.getByRole("button", { name: "देखें कि खरीदार क्या देखेंगे" }).click();
  await expect(page.getByText("यह केवल झलक है। इसे सिर्फ़ आप देख सकते हैं।")).toBeVisible();
  await send(page);

  await pass(browser, "verifications", [name]);
  await pass(browser, "authority", [address]);
  await becomesPublic(page);
  await page.context().close();
});

test("a new broker goes from sign-up to public with the owner's yes", async ({ browser }) => {
  test.setTimeout(180_000);
  const broker = await newPerson(browser, "Broker");
  const owner = await newPerson(browser, "Owner");
  const address = await list(broker.page, "ब्रोकर");
  const page = broker.page;

  await giveTerms(page);
  await page.getByLabel("फ़ाइल चुनें").setInputFiles(paper);
  await page.getByLabel("रेरा पंजीकरण नंबर").fill(`A-${digits(6)}`);
  await page.getByLabel("ब्रोकर का रेरा पंजीकरण").setInputFiles(paper);
  await page.getByLabel("मालिक का मोबाइल नंबर या ईमेल").fill(owner.phone);
  await page.getByRole("button", { name: "मालिक से पूछें" }).click();
  await addPhotos(page);
  await send(page);

  await owner.page.goto("/hi/account/requests");
  await owner.page.getByRole("button", { name: "हाँ, वे डाल सकते हैं" }).click();
  await owner.page.getByLabel("मालिकाना कागज़").setInputFiles(paper);
  await expect(owner.page.getByText("आपका मालिकाना कागज़")).toBeVisible();

  await pass(browser, "verifications", [broker.name, "Identity"]);
  await pass(browser, "verifications", [broker.name, "RERA"], nextYear());
  // The yes counts only after the owner's own paper has passed.
  await pass(browser, "authority", [address, "Ownership papers"]);
  await pass(browser, "authority", [address, "Owner’s consent"]);
  await becomesPublic(page);
  await owner.page.context().close();
  await page.context().close();
});

test("a new builder goes from sign-up to public", async ({ browser }) => {
  test.setTimeout(150_000);
  const { page, name } = await newPerson(browser, "Builder");
  const address = await list(page, "बिल्डर");

  await giveTerms(page);
  await page.getByLabel("फ़ाइल चुनें").setInputFiles(paper);
  await page.getByLabel("कारोबार का पंजीकरण").setInputFiles(paper);
  await page.getByLabel("मालिकाना कागज़").setInputFiles(paper);
  await addPhotos(page);
  await send(page);

  await pass(browser, "verifications", [name, "Identity"]);
  await pass(browser, "verifications", [name, "Business registration"], nextYear());
  await pass(browser, "authority", [address]);
  await becomesPublic(page);
  await page.context().close();
});
