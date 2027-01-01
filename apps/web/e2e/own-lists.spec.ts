import { expect, type Page, test } from "@playwright/test";

// The own list serves every select and every field with suggestions, so it is tried on fields that no page has as such.

const FRUIT = "Apple,Apricot,Banana,Cherry,Date,Elder,Fig,Grape,Guava,Kiwi,Lemon,Mango,Orange,Papaya".split(",");

/** Puts one field at the top of a page and listens to it. */
async function put(page: Page, html: string, lang: "en" | "hi" = "en") {
  await page.goto(`/${lang}/legal/terms`, { waitUntil: "networkidle" });
  await page.evaluate((markup) => {
    document.querySelector("main")!.insertAdjacentHTML("afterbegin", `<label for="tried">Fruit</label>${markup}`);
    const field = document.querySelector<HTMLInputElement>("#tried")!;
    const heard: string[] = [];
    for (const kind of ["input", "change"]) field.addEventListener(kind, () => heard.push(`${kind} ${field.value}`));
    Object.assign(window, { heard });
  }, html);
  return {
    field: page.locator("#tried"),
    list: page.getByRole("listbox", { name: "Fruit" }),
    /** The row the keyboard stands on. */
    here: () => page.locator(".own-rows [data-at]"),
    heard: () => page.evaluate(() => (window as unknown as { heard: string[] }).heard),
  };
}

const select = (names: string[], more: (name: string) => string = () => "") =>
  `<select id="tried">${names.map((name) => `<option value="${name.toLowerCase()}" ${more(name)}>${name}</option>`).join("")}</select>`;

test("the keys walk through a list, round its ends and past what cannot be chosen", async ({ page }) => {
  const more = (name: string) => (name === "Banana" ? "disabled" : name === "Date" ? "hidden" : "");
  const { field, list, here, heard } = await put(page, select(FRUIT.slice(0, 11), more));
  await field.press("Space");
  await expect(list.getByRole("option")).toHaveCount(10);
  await expect(here()).toHaveText("Apple");
  for (const [key, row] of [
    ["ArrowDown", "Apricot"],
    // Banana is switched off.
    ["ArrowDown", "Cherry"],
    ["ArrowUp", "Apricot"],
    ["ArrowUp", "Apple"],
    ["ArrowUp", "Lemon"],
    ["ArrowDown", "Apple"],
    ["End", "Lemon"],
    ["PageUp", "Apricot"],
    ["PageUp", "Apple"],
    ["PageDown", "Kiwi"],
    ["PageDown", "Lemon"],
    ["Home", "Apple"],
    // Two letters typed one after the other are one word.
    ["g", "Grape"],
    ["u", "Guava"],
  ] as const) {
    await page.keyboard.press(key);
    await expect(here(), key).toHaveText(row);
  }
  // Nothing begins so, and the mark stays.
  await page.waitForTimeout(800);
  await page.keyboard.press("z");
  await expect(here()).toHaveText("Guava");
  expect(await heard()).toEqual([]);
  await page.keyboard.press("Enter");
  await expect(list).toHaveCount(0);
  await expect(field).toHaveValue("guava");
  await expect(field).toBeFocused();
  expect(await heard()).toEqual(["input guava", "change guava"]);
});

test("what is switched off, and what is chosen already, changes nothing", async ({ page }) => {
  const { field, list, heard } = await put(
    page,
    select(FRUIT.slice(0, 5), (name) => (name === "Banana" ? "disabled" : "")),
  );
  await field.click();
  const banana = list.getByRole("option", { name: "Banana" });
  // A forced press does not wait until the list has its place, and would land beside it.
  await banana.hover();
  await banana.click({ force: true });
  await expect(list).toBeVisible();
  await list.getByRole("option", { name: "Apple" }).click();
  await expect(list).toHaveCount(0);
  await expect(field).toHaveValue("apple");
  expect(await heard()).toEqual([]);
});

test("a long list is searched, and says when nothing fits", async ({ page }) => {
  const { field, list, here, heard } = await put(page, select(FRUIT));
  await field.click();
  const find = page.getByRole("combobox", { name: "Find in the list" });
  await expect(find).toBeFocused();
  await find.pressSequentially("AN");
  await expect(list.getByRole("option")).toHaveText(["Banana", "Mango", "Orange"]);
  await expect(here()).toHaveText("Banana");
  // These two move in the typed word, and not in the list.
  await page.keyboard.press("End");
  await expect(here()).toHaveText("Banana");
  await find.pressSequentially("x");
  await expect(page.getByText("Nothing with this name.")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(list).toBeAttached();
  await find.fill("mang");
  await expect(page.getByText("Nothing with this name.")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(field).toHaveValue("mango");
  expect(await heard()).toEqual(["input mango", "change mango"]);
  // The next time all of them are back, and the chosen one is marked.
  await field.click();
  await expect(list.getByRole("option")).toHaveCount(14);
  await expect(list.getByRole("option", { selected: true })).toHaveText("Mango");
});

test.describe("suggestions", () => {
  const html = `<input id="tried" list="known"><datalist id="known">${FRUIT.map((name) => `<option value="${name}">`).join("")}</datalist>`;

  test("fit what is typed, and one is taken with the mouse", async ({ page }) => {
    const { field, list, heard } = await put(page, html);
    await field.click();
    await field.pressSequentially("ap");
    await expect(list.getByRole("option")).toHaveText(["Apple", "Apricot", "Grape", "Papaya"]);
    await expect(field).toHaveAttribute("aria-expanded", "true");
    const before = (await heard()).length;
    await list.getByRole("option", { name: "Grape" }).click();
    await expect(field).toHaveValue("Grape");
    await expect(list).toHaveCount(0);
    await expect(field).toHaveAttribute("aria-expanded", "false");
    await expect(field).toBeFocused();
    expect((await heard()).slice(before)).toEqual(["input Grape", "change Grape"]);
  });

  test("go away with Escape and when the field is left, and what was typed stays", async ({ page }) => {
    const { field, list } = await put(page, html);
    await field.click();
    await field.pressSequentially("man");
    await expect(list).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(field).toHaveValue("man");
    await page.keyboard.press("ArrowDown");
    await expect(list.getByRole("option")).toHaveText(["Mango"]);
    // Enter without a mark takes nothing: anything may be written here.
    await page.keyboard.press("Enter");
    await expect(field).toHaveValue("man");
    await field.pressSequentially("x");
    await expect(list).toHaveCount(0);
    await field.fill("fi");
    await expect(list).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(list).toHaveCount(0);
    await expect(field).toHaveValue("fi");
  });

  test("that come from the server later are shown while the field is in use", async ({ page }) => {
    const { field, list } = await put(page, `<input id="tried" list="known"><datalist id="known"></datalist>`);
    await field.click();
    await field.pressSequentially("rai");
    await expect(list).toHaveCount(0);
    const come = () =>
      page.evaluate(() => {
        document.querySelector("#known")!.innerHTML = `<option value="Raipur"><option value="Raigarh">`;
      });
    await come();
    await expect(list.getByRole("option")).toHaveText(["Raipur", "Raigarh"]);
    await page.keyboard.press("Tab");
    await come();
    await page.waitForTimeout(200);
    await expect(list).toHaveCount(0);
  });

  test("come for what was typed before their code was here", async ({ page }) => {
    let start = () => {};
    const held = new Promise<void>((done) => {
      start = done;
    });
    await page.route(/\/_astro\/list\.[^/]+\.js/, async (route) => {
      await held;
      await route.continue();
    });
    const { field, list } = await put(page, html);
    await field.click();
    await field.pressSequentially("ban");
    await expect(list).toHaveCount(0);
    start();
    await expect(list.getByRole("option")).toHaveText(["Banana"]);
  });

  test("are taken with a finger", async ({ browser }) => {
    const context = await browser.newContext({ hasTouch: true, baseURL: process.env.E2E_URL });
    const page = await context.newPage();
    const { field, list } = await put(page, html);
    await field.tap();
    await field.pressSequentially("ban");
    await list.getByRole("option", { name: "Banana" }).tap();
    await expect(field).toHaveValue("Banana");
    await expect(list).toHaveCount(0);
    await context.close();
  });
});
