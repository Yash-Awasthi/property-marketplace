import { expect, test } from "@playwright/test";
import {
  addPhotos,
  close,
  daysAhead,
  fits,
  go,
  list,
  newPerson,
  paper,
  pass,
  phone,
  publicPath,
  see,
  send,
  staffPage,
} from "./people";

test.use({
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});

test("a PG is listed with its rooms, found by its price for a bed, and hidden when full", async ({ browser }) => {
  test.setTimeout(240_000);
  const owner = await newPerson(browser, "मालिक", { slow: false });
  const { page } = owner;
  const { address, offerPath } = await list(page, "pg", "मालिक", "rent");

  const rooms = page.locator("#rooms");
  await rooms.getByLabel("एक बेड की कीमत प्रति माह").fill("7,350");
  await rooms.getByLabel("एक बेड की जमा राशि").fill("0");
  await rooms.getByLabel("अभी खाली बेड").fill("3");
  await rooms.getByRole("button", { name: "कमरे सहेजें" }).click();
  await see(rooms.getByText("सहेजा गया।")).toBeVisible();
  await fits(page);

  await page.getByLabel("कब से उपलब्ध").fill(daysAhead(5));
  await page.getByLabel("नोटिस के दिन").fill("30");
  await page.getByLabel("विवरण", { exact: true }).fill("साफ़ कमरे, घर का खाना और शांत गली।");
  await page.getByRole("radio", { name: "नहीं", exact: true }).check();
  await page.getByRole("button", { name: "सहेजें", exact: true }).click();
  await see(page.getByText("सहेजा गया।", { exact: true }).last()).toBeVisible();
  await page.getByLabel("फ़ाइल चुनें").setInputFiles(paper);
  await page.getByLabel("मालिकाना कागज़").setInputFiles(paper);
  await addPhotos(page);
  await send(page);
  await pass(browser, "verifications", [owner.name]);
  await pass(browser, "authority", [address]);

  // Somebody without an account opens the camera at the property with the link.
  const { latitude, longitude } = await (await page.request.get(`/v1/offers/${offerPath.split("/").at(-1)}`)).json();
  await go(page, offerPath);
  await page.getByRole("button", { name: "लिंक बनाएँ" }).click();
  const link = await page.getByRole("link", { name: "मैं संपत्ति पर हूँ" }).getAttribute("href");
  const helper = await phone(browser, { slow: false });
  await helper.context().grantPermissions(["geolocation", "camera", "microphone"]);
  await helper.context().setGeolocation({ latitude, longitude, accuracy: 8 });
  await go(helper, link!);
  await helper.getByRole("button", { name: "कैमरा खोलें" }).click();
  await fits(helper);
  const shoot = helper.getByRole("button", { name: "फ़ोटो लें" });
  for (let count = 1; count <= 3; count++) {
    await shoot.click();
    await see(helper.getByText(`${count}/3`)).toBeVisible();
  }
  await expect(helper.getByRole("button", { name: "पूरा करें" })).toBeDisabled();
  await helper.getByRole("button", { name: "वीडियो शुरू करें" }).click();
  await see(helper.getByText("हो गया।")).toBeVisible();
  await helper.getByRole("button", { name: "पूरा करें" }).click();
  await expect(helper.getByText(/सब कुछ पहुँच गया/)).toBeVisible();
  await close(helper);
  const path = await publicPath(page);

  const guest = await phone(browser, { slow: false });
  await go(guest, path.replace("/hi/", "/en/"));
  await expect(guest.getByText("₹7,350 a bed").first()).toBeVisible();
  await fits(guest);
  const found = async () => {
    await go(guest, "/en/search?intent=rent&type=pg&sharing=2&maxPrice=7400&minPrice=7300");
    // The browser may show a list again for three minutes. Loading the page again always asks for a new one.
    await guest.reload({ waitUntil: "networkidle" });
    return guest.locator(`a[href*="${path.split("/").at(-1)}"]`).count();
  };
  await expect.poll(found, { timeout: 45_000 }).toBeGreaterThan(0);

  await go(page, offerPath);
  await rooms.getByLabel("अभी खाली बेड").fill("0");
  await rooms.getByRole("button", { name: "कमरे सहेजें" }).click();
  await see(rooms.getByText("सहेजा गया।")).toBeVisible();
  await expect.poll(found, { timeout: 45_000 }).toBe(0);
  await close(owner, guest);
});

test("a question goes from the help page to customer care and back", async ({ browser }) => {
  test.setTimeout(120_000);
  const asker = await newPerson(browser, "ग्राहक", { slow: false });
  const { page } = asker;
  await go(page, "/hi/help");
  await page.getByText("मेरा फ़ोन नंबर कौन देखता है?").click();
  await expect(page.getByText(/साइट पर कोई नहीं/)).toBeVisible();
  await fits(page);
  await page.getByRole("link", { name: "हमें लिखें" }).click();
  await page.waitForURL(/\/hi\/account\/care$/);
  // Somebody who lists nothing is not offered a call.
  await expect(page.getByLabel("कुछ शब्दों में")).toBeVisible();
  await expect(page.getByText("मुझे कॉल करें")).toHaveCount(0);
  const subject = `वापसी कब आएगी ${asker.phone.slice(-6)}`;
  await page.getByLabel("किस बारे में").selectOption("refund");
  await page.getByLabel("कुछ शब्दों में").fill(subject);
  await page.getByLabel("आपका सवाल").fill("मुझे पैसे वापस मिलने थे।");
  await page.getByRole("button", { name: "भेजें", exact: true }).click();
  await expect(page.getByText(/आपके सवाल का नंबर/)).toBeVisible();
  await fits(page);

  const staff = await staffPage(browser, "/en/staff/care");
  const row = staff.getByRole("listitem").filter({ has: staff.getByRole("heading", { name: new RegExp(subject) }) });
  await expect(row.getByText("मुझे पैसे वापस मिलने थे।")).toBeVisible();
  await row.getByLabel("Your answer. The person reads it.").fill("पैसे सोमवार तक आ जाएँगे।");
  await row.getByRole("button", { name: "Answer", exact: true }).click();
  await expect(row).toHaveCount(0);

  await page.getByRole("link", { name: new RegExp(subject) }).click();
  await expect(page.getByText("पैसे सोमवार तक आ जाएँगे।")).toBeVisible();
  await fits(page);
  await page.getByRole("button", { name: "यह सुलझ गया" }).click();
  await expect(page.getByText("बंद", { exact: true })).toBeVisible();
  await expect(page.getByLabel("और लिखें")).toHaveCount(0);
  await close(asker, staff);
});
