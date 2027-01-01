import { expect, test } from "@playwright/test";
import { list, newPerson, noWorker, stateOf } from "./people";

test.use(noWorker);

test("what is typed and pressed before the page runs is not lost", async ({ page }) => {
  let start = () => {};
  const held = new Promise<void>((done) => {
    start = done;
  });
  await page.route(/\/_astro\/.*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  // Only the question counts. A real one would use up a code of the hour that the other tests share.
  await page.route("**/v1/auth/codes", (route) => route.abort());
  await page.goto("/en/sign-in", { waitUntil: "commit" });
  await page.getByLabel(/mobile/i).fill("+919800012");
  await page.getByLabel(/mobile/i).fill("early@example.in");
  await page.getByRole("button", { name: "Send the code" }).click();
  await expect(page.getByLabel(/code/i)).toHaveCount(0);
  const asked = page.waitForRequest((request) => request.url().endsWith("/v1/auth/codes"));
  start();
  expect((await asked).postData()).toContain("early@example.in");
});

test("a part never starts between press and release, so the press lands where it was aimed", async ({ browser }) => {
  const context = await browser.newContext({ storageState: stateOf("owner"), baseURL: process.env.E2E_URL });
  const page = await context.newPage();
  const { items } = await (await page.request.get("/v1/me/offers")).json();
  const { id } = items.find((one: { intent: string; type: string }) => one.intent === "sale" && one.type !== "project");
  let start = () => {};
  const held = new Promise<void>((done) => {
    start = done;
  });
  await page.route(/\/_astro\/.*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`/en/account/offers/${id}`, { waitUntil: "commit" });
  // Its fault takes a line once the part runs, and moves all that is below.
  await page.getByLabel("Price", { exact: true }).fill("many");
  const answer = page.getByRole("group", { name: /^Is there a court case/ }).getByText("I do not know");
  await answer.hover();
  await page.mouse.down();
  start();
  const runs = page.locator("astro-island[data-runs]").filter({ has: answer });
  await page.waitForTimeout(700);
  await expect(runs).toHaveCount(0);
  await page.mouse.up();
  await expect(runs).toHaveCount(1);
  await expect(page.getByText("Write an amount, such as 45 lakh")).toBeVisible();
  const chosen = page
    .getByRole("group", { name: /^Is there a court case/ })
    .getByRole("radio", { name: "I do not know" });
  await expect(chosen).toBeChecked();

  // Somebody who holds on for longer gets the part all the same.
  await page.reload({ waitUntil: "commit" });
  await answer.hover();
  await page.mouse.down();
  await expect(runs).toHaveCount(1);
  await page.mouse.up();
  await context.close();
});

test("a press that makes a half started part finish still lands where it was aimed", async ({ browser }) => {
  test.setTimeout(120_000);
  const { page } = await newPerson(browser, "मालिक", { slow: false });
  await list(page, "house", "मालिक", "sale");
  // React starts a part in slices, one message each. Without them it stays half started until a press finishes it.
  await page.addInitScript(() => {
    window.MessageChannel = class {
      port1 = {};
      port2 = { postMessage() {} };
    } as unknown as typeof MessageChannel;
  });
  let start = () => {};
  const held = new Promise<void>((done) => {
    start = done;
  });
  await page.route(/\/_astro\/.*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(page.url(), { waitUntil: "commit" });
  const answer = (question: RegExp, text: string) =>
    page.getByRole("group", { name: question }).last().getByRole("radio", { name: text, exact: true });
  const [agree, died, loan] = [
    answer(/^क्या सभी मालिक/, "हाँ"),
    answer(/^क्या कागज़ों में/, "नहीं"),
    answer(/^क्या इस संपत्ति पर/, "नहीं"),
  ];
  await agree.check();
  await died.check();
  // In the middle of a small screen, with the upper end of the group out of sight.
  await loan.evaluate((radio) => radio.scrollIntoView({ block: "center" }));
  await loan.hover();
  const part = page.locator("astro-island").filter({ has: loan }).last();
  const started = () =>
    part.evaluate((island) => Object.keys(island).some((key) => key.startsWith("__reactContainer")));
  start();
  await expect.poll(started).toBe(true);
  await expect(part).not.toHaveAttribute("data-runs");

  const before = (await loan.boundingBox())!.y;
  await page.mouse.down();
  await page.waitForTimeout(100);
  await page.mouse.up();
  await expect(part).toHaveAttribute("data-runs");
  await expect(page.getByText("चारों सवालों के जवाब दें").first()).toBeVisible();
  for (const given of [agree, died, loan]) await expect(given).toBeChecked();
  expect(Math.abs((await loan.boundingBox())!.y - before), "the questions stay where they are").toBeLessThan(2);
  await page.context().close();
});

test("an early press counts when the page moves away under the finger, not when the finger moves away", async ({
  page,
}) => {
  const sent: string[] = [];
  await page.route("**/v1/auth/codes", (route) => {
    sent.push(route.request().postData() ?? "");
    return route.fulfill({ status: 400, json: { code: "WRONG", message: "Not now" } });
  });
  for (const moves of ["finger", "page"]) {
    let start = () => {};
    const held = new Promise<void>((done) => {
      start = done;
    });
    await page.route(/\/_astro\/.*\.js/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/en/sign-in", { waitUntil: "commit" });
    await page.getByLabel(/mobile/i).fill(`${moves}@example.in`);
    const button = page.getByRole("button", { name: "Send the code" });
    await button.hover();
    await page.mouse.down();
    if (moves === "finger") await page.mouse.move(5, 300);
    else
      await page.evaluate(() => {
        const block = document.createElement("div");
        block.style.height = "200px";
        document.body.prepend(block);
      });
    await page.mouse.up();
    start();
    await expect(page.locator("astro-island[data-runs]").filter({ has: button })).toHaveCount(1);
    await page.unroute(/\/_astro\/.*\.js/);
  }
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toContain("page@example.in");
});

test("a sum typed before the page runs is worked out", async ({ page }) => {
  let start = () => {};
  const held = new Promise<void>((done) => {
    start = done;
  });
  await page.route(/\/_astro\/.*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/en/tools", { waitUntil: "commit" });
  await page.getByLabel("Loan amount").fill("25 lakh");
  await page.getByLabel("Yearly interest").fill("8.5");
  await page.getByLabel("Years").fill("20");
  start();
  await expect(page.locator("#emi").getByRole("status")).toContainText("₹21,69");
  await expect(page.getByLabel("Loan amount")).toHaveValue("25 lakh");
});

test("a form of the account keeps what is typed and pressed before its own code is here", async ({ browser }) => {
  const context = await browser.newContext({ storageState: stateOf("broker"), baseURL: process.env.E2E_URL });
  const page = await context.newPage();
  const { items } = await (await page.request.get("/v1/me/offers")).json();
  const { id } = items.find((item: { intent: string }) => item.intent === "sale");
  let start = () => {};
  const held = new Promise<void>((done) => {
    start = done;
  });
  await page.route(/\/_astro\/offer\..*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  // Only the question counts. The offer stays as it is for the other tests.
  await page.route(`**/v1/offers/${id}*/**`, (route) =>
    route.request().method() === "GET" ? route.continue() : route.abort(),
  );
  await page.route(`**/v1/offers/${id}`, (route) =>
    route.request().method() === "GET" ? route.continue() : route.abort(),
  );
  await page.goto(`/en/account/offers/${id}`, { waitUntil: "commit" });
  const words = page.getByLabel("Description", { exact: true });
  await words.fill("Typed before the code was here");
  // All the rest of the page runs by now. The other tests may have left notices, which the name counts.
  await expect(page.getByRole("link", { name: /^My account/ }).first()).toBeVisible();
  await page.waitForTimeout(1500);
  const asked = page.waitForRequest((request) => request.method() !== "GET" && request.url().includes(id));
  await page.locator("form").filter({ has: words }).getByRole("button", { name: "Save", exact: true }).click();
  start();
  expect((await asked).postData()).toContain("Typed before the code was here");
  await expect(words).toHaveValue("Typed before the code was here");
  expect(new URL(page.url()).search).toBe("");
  await context.close();
});
test("a button whose part is not loaded yet works at the first tap", async ({ page }) => {
  const loaded: string[] = [];
  page.on("request", (request) => request.resourceType() === "script" && loaded.push(request.url()));
  await page.setViewportSize({ width: 412, height: 839 });
  await page.goto("/en/search?intent=sale&type=home", { waitUntil: "networkidle" });
  const before = loaded.length;
  await page.getByRole("button", { name: "Show the map" }).click();
  await expect(page.getByRole("button", { name: "Show the list only" })).toBeVisible();
  expect(loaded.length).toBeGreaterThan(before);
  await page.getByRole("button", { name: "Save this search" }).click();
  await expect(page).toHaveURL(/\/en\/sign-in\?next=/);
});

test("a click by a screen reader, with no pointer before it, works on a part that is not loaded yet", async ({
  page,
}) => {
  await page.goto("/en/search?intent=sale&type=home", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Save this search" }).evaluate((button: HTMLElement) => button.click());
  await expect(page).toHaveURL(/\/en\/sign-in\?next=/);
});

test("a part that does not load says so and offers another try", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "signed_in", value: "1", url: baseURL! }]);
  const reported = page.waitForRequest("**/page-report");
  await page.route(/\/_astro\/notices\..*\.js/, (route) => route.abort());
  await page.goto("/hi/account");
  await expect(page.getByRole("heading", { name: "यह पेज नहीं दिखाया जा सका" })).toBeVisible();
  expect((await reported).headers()["content-type"]).toBe("application/json");
  await page.unroute(/\/_astro\/notices\..*\.js/);
  await page.getByRole("button", { name: "फिर कोशिश करें" }).click();
  await expect(page.getByRole("heading", { name: "यह पेज नहीं दिखाया जा सका" })).toHaveCount(0);
});
