import { expect, test } from "@playwright/test";
import { noWorker, stateOf } from "./people";

test.use(noWorker);

const own = ".own-panel:visible";

test("a list opens in our own look, by mouse, finger and keyboard", async ({ page }) => {
  await page.goto("/en", { waitUntil: "networkidle" });
  const type = page.locator("select[name=type]").first();
  await type.click();
  const list = page.getByRole("listbox", { name: "Property type" });
  await expect(list.getByRole("option", { selected: true })).toHaveText("Any type");
  await list.getByRole("option", { name: "Plot", exact: true }).click();
  await expect(type).toHaveValue("plot");
  await expect(page.locator(own)).toHaveCount(0);
  await expect(type).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await expect(list).toBeVisible();
  // Letters go to the first that begins with them.
  await page.keyboard.type("fl");
  await page.keyboard.press("Enter");
  await expect(type).toHaveValue("flat");
  await page.keyboard.press("Space");
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(own)).toHaveCount(0);
  await expect(type).toHaveValue("flat");
});

test("a press on the words of a list moves the focus and opens nothing", async ({ page }) => {
  await page.goto("/en/search", { waitUntil: "networkidle" });
  await page.locator("label[for=search-type] > span").click();
  await expect(page.locator("#search-type")).toBeFocused();
  await expect(page.locator(own)).toHaveCount(0);
});

test("suggestions stand below the field and are taken with the keyboard", async ({ page }) => {
  await page.goto("/en/search", { waitUntil: "networkidle" });
  const city = page.locator("input[name=city]");
  await city.click();
  await city.pressSequentially("raip");
  await expect(page.getByRole("option", { name: "Raipur" }).first()).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(city).toHaveValue(/Raipur/);
  await expect(page.locator(own)).toHaveCount(0);
});

test.describe("signed in", () => {
  test.use({ storageState: stateOf("owner") });

  test("a wrong field says what to do in the language of the page", async ({ page }) => {
    await page.goto("/hi/account/settings", { waitUntil: "networkidle" });
    const name = page.getByLabel("नाम", { exact: true }).first();
    const kept = await name.inputValue();
    await name.fill("");
    await page.getByRole("button", { name: "सहेजें", exact: true }).first().click();
    await expect(page.getByRole("alert").filter({ hasText: "आगे बढ़ने के लिए इसे भरें।" })).toBeVisible();
    await name.fill(kept);
    await expect(page.locator(".own-fault")).toHaveCount(0);
  });

  test("a button shows that it works, and a tick when it is done", async ({ page }) => {
    await page.goto("/en/account/settings", { waitUntil: "networkidle" });
    let answer = () => {};
    const wait = new Promise<void>((done) => {
      answer = done;
    });
    await page.route("**/v1/me", async (route) => {
      if (route.request().method() === "PATCH") await wait;
      await route.continue();
    });
    const save = page.getByRole("button", { name: "Save", exact: true }).first();
    await save.click();
    await expect(save).toHaveAttribute("data-work", "busy");
    answer();
    await expect(save).toHaveAttribute("data-work", "done");
    await expect(save).not.toHaveAttribute("data-work");
    await expect(save).toBeEnabled();
  });

  test("a button shows that it failed", async ({ page }) => {
    await page.goto("/en/account/settings", { waitUntil: "networkidle" });
    await page.route("**/v1/me", (route) =>
      route.request().method() === "PATCH" ? route.fulfill({ status: 500, json: {} }) : route.continue(),
    );
    const save = page.getByRole("button", { name: "Save", exact: true }).first();
    await save.click();
    await expect(save).toHaveAttribute("data-work", "failed");
    await expect(save).toBeEnabled();
  });
});
