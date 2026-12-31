import { expect, type Page, test } from "@playwright/test";

// The calendar serves every date field of the site, so it is tried on fields of its own, with limits that no page has together.

/** A Wednesday in India. */
const TODAY = "2027-03-17";

async function field(page: Page, set: Record<string, string>, lang: "en" | "hi" = "en") {
  await page.clock.setFixedTime(new Date(`${TODAY}T06:00:00Z`));
  await page.goto(`/${lang}/legal/terms`, { waitUntil: "networkidle" });
  await page.evaluate((attributes) => {
    const [label, input] = [document.createElement("label"), document.createElement("input")];
    label.textContent = "First day";
    label.htmlFor = input.id = "tried";
    for (const [name, value] of Object.entries({ type: "date", ...attributes })) input.setAttribute(name, value);
    const heard: string[] = [];
    for (const kind of ["input", "change"]) input.addEventListener(kind, () => heard.push(`${kind} ${input.value}`));
    Object.assign(window, { heard });
    document.querySelector("main")!.prepend(label, input);
  }, set);
  const input = page.locator("#tried");
  const panel = page.getByRole("dialog", { name: "First day" });
  await input.click();
  await expect(panel).toBeVisible();
  return {
    input,
    panel,
    day: (date: string) => panel.locator(`[data-day="${date}"]`),
    time: (time: string) => panel.locator(`[data-time="${time}"]`),
    /** The day the keyboard stands on. */
    here: () => page.evaluate(() => (document.activeElement as HTMLElement).dataset.day),
    heard: () => page.evaluate(() => (window as unknown as { heard: string[] }).heard),
    ok: panel.getByRole("button", { name: /^(OK|ठीक)/ }),
  };
}

test("a day is chosen, said in words and given to the form once", async ({ page }) => {
  const { input, panel, day, ok, here, heard } = await field(page, {});
  await expect(panel.locator(".own-title")).toHaveText("March 2027");
  await expect(day(TODAY)).toHaveAttribute("aria-current", "date");
  expect(await here()).toBe(TODAY);
  await expect(panel.getByRole("status")).toHaveText("Choose a day");
  await expect(ok).toBeDisabled();
  await day("2027-03-25").click();
  await expect(panel.getByRole("status")).toContainText(/Thu, 25 March,? 2027/);
  // Nothing is given to the form before OK.
  expect(await heard()).toEqual([]);
  await ok.click();
  await expect(panel).toHaveCount(0);
  await expect(input).toHaveValue("2027-03-25");
  await expect(input).toBeFocused();
  expect(await heard()).toEqual(["input 2027-03-25", "change 2027-03-25"]);
});

test("leaving the calendar leaves the old day", async ({ page }) => {
  const { input, panel, day, heard } = await field(page, { value: "2027-03-05" });
  await expect(day("2027-03-05")).toHaveAttribute("aria-pressed", "true");
  await day("2027-03-25").click();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(input).toHaveValue("2027-03-05");
  expect(await heard()).toEqual([]);
});

test("a second press on a day says OK", async ({ page }) => {
  const { input, panel, day } = await field(page, {});
  await day("2027-03-09").dblclick();
  await expect(panel).toHaveCount(0);
  await expect(input).toHaveValue("2027-03-09");
});

for (const [from, keys, to] of [
  ["2027-02-28", "ArrowRight", "2027-03-01"],
  ["2027-03-01", "ArrowLeft", "2027-02-28"],
  ["2027-03-03", "ArrowUp", "2027-02-24"],
  ["2026-12-28", "ArrowDown", "2027-01-04"],
  // The week begins on Sunday.
  ["2027-03-17", "Home", "2027-03-14"],
  ["2027-03-17", "End", "2027-03-20"],
  ["2027-03-14", "Home", "2027-03-14"],
  // A month that is shorter ends on its own last day.
  ["2027-03-31", "PageUp", "2027-02-28"],
  ["2028-01-31", "PageDown", "2028-02-29"],
  ["2027-12-15", "PageDown", "2028-01-15"],
] as const) {
  test(`with the keyboard from ${from} by ${keys} to ${to}`, async ({ page }) => {
    const { input, panel, here } = await field(page, { value: from });
    await page.keyboard.press(keys);
    expect(await here()).toBe(to);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(panel).toHaveCount(0);
    await expect(input).toHaveValue(to);
  });
}

test("days outside the limits cannot be chosen in any way", async ({ page }) => {
  const { panel, day, here } = await field(page, { min: "2027-03-20", max: "2027-04-10" });
  // Today is too early, so the calendar opens on the first day that fits.
  expect(await here()).toBe("2027-03-20");
  await expect(day("2027-03-19")).toBeDisabled();
  await expect(day("2027-03-20")).toBeEnabled();
  await expect(panel.getByRole("button", { name: "Today" })).toBeHidden();
  await page.keyboard.press("ArrowLeft");
  expect(await here()).toBe("2027-03-20");
  await expect(panel.getByRole("button", { name: "Earlier" })).toBeDisabled();
  await panel.getByRole("button", { name: "Later" }).click();
  await expect(panel.locator(".own-title")).toHaveText("April 2027");
  await expect(panel.getByRole("button", { name: "Later" })).toBeDisabled();
  await expect(day("2027-04-10")).toBeEnabled();
  await expect(day("2027-04-11")).toBeDisabled();
});

test("a month is chosen from the year, and a day it does not have becomes one that it has", async ({ page }) => {
  const { panel, day, here } = await field(page, { value: "2027-03-31", max: "2028-05-31" });
  await panel.locator(".own-title").click();
  await expect(panel.locator(".own-title")).toHaveText("2027");
  await expect(panel.locator("[data-month]")).toHaveCount(12);
  await panel.getByRole("button", { name: "Later" }).click();
  await expect(panel.locator(".own-title")).toHaveText("2028");
  await expect(panel.locator('[data-month="2028-06"]')).toBeDisabled();
  await expect(panel.getByRole("button", { name: "Later" })).toBeDisabled();
  await panel.locator('[data-month="2028-02"]').click();
  await expect(panel.locator(".own-title")).toHaveText("February 2028");
  expect(await here()).toBe("2028-02-28");
  await expect(day("2028-02-29")).toBeVisible();
});

test("a field that may be empty can be emptied, a needed one cannot", async ({ page }) => {
  const free = await field(page, { value: "2027-03-05" });
  await free.panel.getByRole("button", { name: "Clear" }).click();
  await expect(free.input).toHaveValue("");
  expect(await free.heard()).toEqual(["input ", "change "]);
  const needed = await field(page, { value: "2027-03-05", required: "" });
  await expect(needed.panel.getByRole("button", { name: "Clear" })).toBeHidden();
});

test("today is one press away", async ({ page }) => {
  const { input, panel, ok } = await field(page, { value: "2025-01-01" });
  await panel.getByRole("button", { name: "Today" }).click();
  await expect(panel.locator(".own-title")).toHaveText("March 2027");
  await ok.click();
  await expect(input).toHaveValue(TODAY);
});

test.describe("with a time", () => {
  const timed = { type: "datetime-local" };

  test("the day alone is not enough", async ({ page }) => {
    const { input, panel, day, time, ok } = await field(page, timed);
    await day("2027-03-25").click();
    await expect(panel.getByRole("status")).toContainText("now choose a time");
    await expect(ok).toBeDisabled();
    await time("14:30").click();
    await expect(time("14:30")).toHaveAttribute("aria-selected", "true");
    await expect(panel.getByRole("status")).toContainText(/2:30/);
    await ok.click();
    await expect(input).toHaveValue("2027-03-25T14:30");
  });

  test("a time without a day takes the day one stands on", async ({ page }) => {
    const { input, time, ok } = await field(page, timed);
    await time("10:00").click();
    await ok.click();
    await expect(input).toHaveValue(`${TODAY}T10:00`);
  });

  test("on the first day only the times after the limit are open, and a time that no longer fits is dropped", async ({
    page,
  }) => {
    const { panel, day, time, ok } = await field(page, {
      ...timed,
      min: "2027-03-20T11:00",
      max: "2027-03-22T18:00",
      value: "2027-03-21T09:15",
    });
    await expect(ok).toBeEnabled();
    await day("2027-03-20").click();
    await expect(time("10:45")).toBeDisabled();
    await expect(time("11:00")).toBeEnabled();
    await expect(ok).toBeDisabled();
    await expect(panel.getByRole("status")).toContainText("now choose a time");
    await day("2027-03-22").click();
    await expect(time("18:00")).toBeEnabled();
    await expect(time("18:15")).toBeDisabled();
  });

  test("the steps of the field are kept, and a time between them is not lost", async ({ page }) => {
    const { panel, time } = await field(page, { ...timed, step: "3600", value: "2027-03-21T09:20" });
    // 24 whole hours, and the one that was there.
    await expect(panel.locator("[data-time]")).toHaveCount(25);
    await expect(time("09:20")).toHaveAttribute("aria-selected", "true");
    await time("09:00").focus();
    await page.keyboard.press("ArrowDown");
    await expect(time("09:20")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(time("10:00")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(time("09:20")).toBeFocused();
  });
});

test("in Hindi", async ({ page }) => {
  const { panel, day, ok, input } = await field(page, {}, "hi");
  await expect(panel.locator(".own-title")).toHaveText(/मार्च/);
  await expect(panel.getByRole("status")).toHaveText(/दिन/);
  await day("2027-03-25").click();
  await ok.click();
  // What the form gets is the same in every language.
  await expect(input).toHaveValue("2027-03-25");
});
