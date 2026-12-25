import { expect, test } from "@playwright/test";
import {
  addPhotos,
  close,
  daysAhead,
  digits,
  fits,
  giveSaleTerms,
  go,
  list,
  newPerson,
  paper,
  pass,
  publicPath,
  see,
  send,
  staffPage,
} from "./people";

/** Those who offer a property, from sign-up to the end, in Hindi on a small phone with a slow network. */

test.use({ actionTimeout: 45_000 });

for (const large of [false, true]) {
  test(`the owner of a house${large ? ", with text twice the size" : ""}`, async ({ browser }) => {
    test.setTimeout(420_000);
    const owner = await newPerson(browser, "मालिक", { large });
    const { page } = owner;
    await fits(page);
    const { address, offerPath } = await list(page, "house", "मालिक");
    await giveSaleTerms(page);
    await page.getByLabel("फ़ाइल चुनें").setInputFiles(paper);
    await page.getByLabel("मालिकाना कागज़").setInputFiles(paper);
    await addPhotos(page);
    await page.getByRole("button", { name: "देखें कि खरीदार क्या देखेंगे" }).click();
    await see(page.getByText("यह केवल झलक है। इसे सिर्फ़ आप देख सकते हैं।")).toBeVisible();
    await fits(page);
    await send(page);

    await pass(browser, "verifications", [owner.name]);
    await pass(browser, "authority", [address]);
    const propertyPath = await publicPath(page);
    await go(page, propertyPath);
    await see(page.locator("main")).toContainText("₹45 लाख");
    await fits(page);

    await go(page, offerPath);
    await page.getByRole("button", { name: "हाँ, अभी उपलब्ध है" }).click();
    await page.getByRole("button", { name: "बिक गई" }).click();
    await see(page.getByRole("button", { name: "फिर खोलें" })).toBeVisible();
    await go(page, propertyPath);
    await see(page.getByText("यह संपत्ति अब उपलब्ध नहीं है।")).toBeVisible();
    await fits(page);
    await close(owner);
  });
}

test("a broker with the owner's yes, until the owner takes it back", async ({ browser }) => {
  test.setTimeout(480_000);
  const broker = await newPerson(browser, "ब्रोकर");
  const owner = await newPerson(browser, "मालिक");
  const { page } = broker;
  const { address } = await list(page, "house", "ब्रोकर");
  await giveSaleTerms(page);
  await page.getByLabel("फ़ाइल चुनें").setInputFiles(paper);
  await page.getByLabel("रेरा पंजीकरण नंबर").fill(`A-${digits(6)}`);
  await page.getByLabel("ब्रोकर का रेरा पंजीकरण").setInputFiles(paper);
  await page.getByLabel("मालिक का मोबाइल नंबर या ईमेल").fill(owner.phone);
  await page.getByRole("button", { name: "मालिक से पूछें" }).click();
  await addPhotos(page);
  await send(page);

  await go(owner.page, "/hi/account/requests");
  await fits(owner.page);
  await owner.page.getByRole("button", { name: "हाँ, वे डाल सकते हैं" }).click();
  await owner.page.getByLabel("मालिकाना कागज़").setInputFiles(paper);
  await see(owner.page.getByText("आपका मालिकाना कागज़")).toBeVisible();

  await pass(browser, "verifications", [broker.name, "Identity"]);
  await pass(browser, "verifications", [broker.name, "RERA"], { endsOn: daysAhead(365) });
  // The yes counts only after the owner's own paper has passed.
  await pass(browser, "authority", [address, "Ownership papers"]);
  await pass(browser, "authority", [address, "Owner’s consent"]);
  const propertyPath = await publicPath(page);
  await go(owner.page, propertyPath);
  await see(owner.page.locator("main")).toContainText(broker.name);
  await fits(owner.page);

  await go(owner.page, "/hi/account/requests");
  await owner.page.getByRole("button", { name: "मेरी सहमति वापस लें" }).click();
  await see(owner.page.getByText("आपने वापस लिया")).toBeVisible();
  await go(owner.page, propertyPath);
  await see(owner.page.getByText("यह संपत्ति अब उपलब्ध नहीं है।")).toBeVisible();
  await close(broker, owner);
});

test("a builder with a project", async ({ browser }) => {
  test.setTimeout(480_000);
  const builder = await newPerson(browser, "बिल्डर");
  const { page } = builder;
  const { address } = await list(page, "project", "बिल्डर");
  await giveSaleTerms(page);
  await page.getByLabel("फ़ाइल चुनें").setInputFiles(paper);
  await page.getByLabel("कारोबार का पंजीकरण").setInputFiles(paper);
  // The project's registration is asked for twice: as the builder's proof, then for this offer.
  const registration = page.getByLabel("प्रोजेक्ट का रेरा पंजीकरण");
  await see(registration).toHaveCount(2);
  await registration.first().setInputFiles(paper);
  await see(registration).toHaveCount(1);
  await registration.setInputFiles(paper);
  await addPhotos(page);
  await send(page);

  await pass(browser, "verifications", [builder.name, "Identity"]);
  for (const kind of ["Business registration", "Project’s RERA"]) {
    await pass(browser, "verifications", [builder.name, kind], { endsOn: daysAhead(365) });
  }
  await pass(browser, "authority", [address]);
  await go(page, await publicPath(page));
  await see(page.locator("main")).toContainText("₹45 लाख से शुरू");
  await fits(page);
  await close(builder);
});

// A video call can be joined only from 15 minutes before a time that is at least 30 minutes ahead,
// so land that needs one cannot become public here. The journey goes as far as a day allows.
test("the seller of a plot, up to the booked video check", async ({ browser }) => {
  test.setTimeout(480_000);
  const owner = await newPerson(browser, "मालिक");
  const { page } = owner;
  const { address, offerPath } = await list(page, "plot", "मालिक");
  await giveSaleTerms(page);
  await page.getByLabel("फ़ाइल चुनें").setInputFiles(paper);
  await page.getByLabel("मालिकाना कागज़").setInputFiles(paper);
  await addPhotos(page);
  await send(page);
  await pass(browser, "verifications", [owner.name]);
  await pass(browser, "authority", [address]);

  await go(page, offerPath);
  await see(page.getByText("वीडियो जाँच सही होने के बाद यह समय लें।")).toBeVisible();
  await page.getByLabel("आपके लिए ठीक समय").fill(`${daysAhead(3)}T11:00`);
  await page.getByRole("button", { name: "ये समय भेजें" }).click();
  await see(page.getByText("हमारा इंतज़ार")).toBeVisible();
  await fits(page);

  const reviewer = await staffPage(browser, "/en/staff/live-video");
  const row = reviewer.getByRole("listitem").filter({ hasText: owner.name });
  await row.getByRole("button", { name: /^Accept:/ }).click();
  await see(row.getByRole("button", { name: /^Accept:/ })).toHaveCount(0);

  await go(page, offerPath);
  await see(page.getByText("समय तय", { exact: true })).toBeVisible();
  await see(page.getByText(/तय समय से 15 मिनट पहले यह पेज खोलें/)).toBeVisible();
  await expect(page.getByText("जाँच चल रही है").first()).toBeVisible();
  await fits(page);

  // The seller gives up: the appointment leaves the reviewer's list, and the offer is taken back.
  await page.getByRole("button", { name: "रद्द करें", exact: true }).click();
  await see(page.getByText("तय नहीं", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "वापस लें", exact: true }).click();
  await see(page.getByRole("button", { name: "फिर खोलें" })).toBeVisible();
  await reviewer.reload();
  await see(reviewer.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(row).toHaveCount(0);
  await close(owner, reviewer);
});
