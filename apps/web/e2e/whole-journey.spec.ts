import { test } from "@playwright/test";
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
  pictures,
  publicPath,
  see,
  send,
  staffPage,
} from "./people";
import { bringForward } from "./stack";

/** Those who offer a property, from sign-up to the end, in Hindi on a small phone with a slow network. */

test.use({
  actionTimeout: 45_000,
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});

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
    await page.getByRole("button", { name: "प्रस्ताव बंद करें" }).click();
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
  await owner.page.getByRole("button", { name: "मेरी सहमति वापस लें" }).click({ delay: 750 });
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

test("the seller of a plot, with the video check and a visit that a reviewer asks for", async ({ browser }) => {
  test.setTimeout(600_000);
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

  const book = async (queue: "live-video" | "site-visits", about: string) => {
    await go(page, offerPath);
    await page
      .getByLabel("आपके लिए ठीक समय")
      .first()
      .fill(`${daysAhead(3)}T11:00`);
    await page.getByRole("button", { name: "ये समय भेजें" }).first().click();
    await see(page.getByText("हमारा इंतज़ार")).toBeVisible();
    await fits(page);
    const reviewer = await staffPage(browser, `/en/staff/${queue}`);
    const row = reviewer.getByRole("listitem").filter({ hasText: about });
    await row.getByRole("button", { name: /^Accept:/ }).click();
    await see(row.getByRole("button", { name: /^Accept:/ })).toHaveCount(0);
    return { reviewer, row };
  };

  const visitStep = page.getByRole("heading", { name: "हमारे कर्मचारी की विज़िट" });
  await go(page, offerPath);
  await see(page.getByRole("heading", { name: "ज़मीन का लाइव वीडियो" })).toBeVisible();
  await see(visitStep).toHaveCount(0);
  const asking = await staffPage(browser, "/en/staff/listings");
  const asked = await asking.evaluate(
    (path) =>
      fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "The corner stones are not on the photos." }),
      }).then((reply) => reply.status),
    `/v1/staff/offers/${offerPath.slice(-36)}/live-check`,
  );
  see(asked).toBe(200);
  await asking.context().close();
  await go(page, offerPath);
  await see(visitStep).toBeVisible();
  await see(page.getByText("वीडियो जाँच सही होने के बाद यह समय लें।")).toBeVisible();
  const video = await book("live-video", owner.name);
  await go(page, offerPath);
  await see(page.getByText(/तय समय से 15 मिनट पहले यह पेज खोलें/)).toBeVisible();
  await bringForward(offerPath);
  await go(page, offerPath);
  await video.row.getByRole("button", { name: "Video call" }).click();
  await page.getByRole("button", { name: "उठाएँ" }).click();
  await see(page.getByRole("button", { name: "कॉल खत्म करें" })).toBeVisible();
  await fits(page);
  for (const point of [/face matches/, /matches the pin/, /whole boundary/, /Nobody else/]) {
    await video.row.getByLabel(point).check();
  }
  await video.row.getByLabel("Corners of the land seen (3 or more)").fill("4");
  await video.row.getByLabel("Seller’s latitude during the call").fill("21.2514");
  await video.row.getByLabel("Seller’s longitude during the call").fill("81.6296");
  await video.row.getByLabel("Papers shown, one on each line").fill("Sale deed");
  await video.row.getByLabel("Reason", { exact: true }).last().fill("The seller walked along the whole boundary.");
  await video.row.getByRole("button", { name: "Pass", exact: true }).click();
  await see(video.row).toHaveCount(0);

  const visit = await book("site-visits", address);
  const [latitude, longitude] = /(\d+\.\d{5}),(\d+\.\d{5})/
    .exec(await visit.row.innerText())!
    .slice(1)
    .map(Number);
  await visit.reviewer.context().grantPermissions(["geolocation"]);
  await visit.reviewer.context().setGeolocation({ latitude: latitude!, longitude: longitude!, accuracy: 8 });
  await visit.row.getByRole("button", { name: "I am here: use my position" }).click();
  await see(visit.row.getByText(/^Position read/)).toBeVisible();
  await visit.row.getByLabel("Photos you took there (at least 2)").setInputFiles(await pictures(visit.reviewer, 2));
  await see(visit.row.getByText("2 photos sent")).toBeVisible();
  await visit.row.getByLabel("What you saw").fill("Stood at the gate. The corner stones are there.");
  await visit.row.getByRole("button", { name: "Pass", exact: true }).click();
  await see(visit.row).toHaveCount(0);

  await go(page, offerPath);
  const propertyPath = await publicPath(page);
  await go(page, propertyPath);
  await see(page.locator("main")).toContainText("₹45 लाख");
  await fits(page);
  await close(owner, video.reviewer, visit.reviewer);
});
