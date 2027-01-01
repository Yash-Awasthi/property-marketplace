import { expect, type Page, test } from "@playwright/test";
import { codeIn, digits, fits, go, phone, stateOf } from "./people";

/** What the phone or the computer of a person brings along, and the site takes up. */

declare global {
  interface Window {
    giveCode?: (code: string) => void;
    stopped?: boolean;
  }
}

test.describe("letters twice as large", () => {
  for (const path of ["/en", "/hi/search?intent=buy", "/en/sign-in", "/hi/prices", "/en/legal/terms"]) {
    test(`everything on ${path} stays on a small phone`, async ({ browser }) => {
      const page = await phone(browser, { slow: false, large: true });
      await go(page, path);
      await expect(page.locator("meta[name=text-scale]")).toHaveAttribute("content", "scale");
      await fits(page);
      const cut = await page
        .locator("nav[data-bar] a")
        .evaluateAll((links) => links.filter((link) => link.scrollWidth > link.clientWidth).length);
      expect(cut).toBe(0);
      await page.context().close();
    });
  }

  test("the menu of the account does not lie over the page that is open", async ({ browser }) => {
    const page = await phone(browser, { slow: false, large: true });
    await page.context().addCookies((await storedCookies()).cookies);
    await go(page, "/en/account/settings");
    const open = page.locator("nav a[aria-current=page]").filter({ hasText: "Settings" });
    await expect(open).toBeVisible();
    const [one, two] = await Promise.all([
      open.evaluate(wordsOf),
      page.locator("label", { hasText: "All pages" }).evaluate(wordsOf),
    ]);
    expect(one.bottom <= two.top || two.bottom <= one.top || one.right <= two.left).toBe(true);
    await fits(page);
    await page.context().close();
  });
});

const storedCookies = async () => {
  const { readFile } = await import("node:fs/promises");
  return JSON.parse(await readFile(stateOf("owner"), "utf8"));
};

/** The place of the words themselves, without the space around them. */
function wordsOf(element: Element) {
  const range = document.createRange();
  range.selectNodeContents(element);
  const { left, right, top, bottom } = range.getBoundingClientRect();
  return { left, right, top, bottom };
}

test("in the colours of the system, lines show buttons and what is chosen", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await go(page, "/en");
  const outline = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((one) => getComputedStyle(one).outline);
  expect(await outline("form input[type=radio]:checked + span")).toMatch(/solid 2px|2px solid/);
  expect(await outline("form button[type=submit]")).toMatch(/solid 1px|1px solid/);
  // The ring of the keyboard still wins.
  await page.locator("form button[type=submit]").first().focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  expect(await outline("form button[type=submit]")).toMatch(/solid 3px|3px solid/);
});

test("somebody who wants more contrast gets darker lines and no glass", async ({ page }) => {
  await go(page, "/en/search?intent=buy");
  const look = () =>
    page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      return ["--field-line", "--blur"].map((name) => root.getPropertyValue(name));
    });
  const usual = await look();
  await page.emulateMedia({ contrast: "more" });
  const [line, blur] = await look();
  expect(blur).toBe("none");
  expect(line).not.toBe(usual[0]);
});

/** Stands in for Chrome on a phone that reads the message. */
const readsMessages = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(window, "OTPCredential", { value: class {}, configurable: true });
    navigator.credentials.get = ({ signal }: CredentialRequestOptions = {}) =>
      new Promise((done, fail) => {
        window.giveCode = (code) => done({ code } as never);
        signal?.addEventListener("abort", () => {
          window.stopped = true;
          fail(new DOMException("Stopped", "AbortError"));
        });
      });
  });

test("a code out of the message goes on by itself, and the badge goes at sign-out", async ({ page }) => {
  await readsMessages(page);
  await page.addInitScript(() => {
    navigator.setAppBadge = async (unread = -1) => sessionStorage.setItem("badge", String(unread));
  });
  const number = `7${digits(9)}`;
  await go(page, "/en/sign-in?next=/en/account");
  const contact = page.getByLabel(/mobile/i);
  await expect(contact).toHaveAttribute("autocomplete", /^(username|tel|email) webauthn$/);
  await contact.fill(number);
  await page.getByRole("button", { name: "Send the code" }).click();
  await page.waitForFunction(() => window.giveCode);
  // Another number: nobody waits for the message any more.
  await page.getByRole("button", { name: "Change the number" }).click();
  await page.waitForFunction(() => window.stopped);
  await page.getByRole("button", { name: "Send the code" }).click();
  await expect(page.getByLabel("6-digit code")).toBeFocused();
  await page.evaluate(() => delete window.stopped);
  const code = await codeIn(page, number);
  await expect(async () => {
    await page.evaluate((given) => window.giveCode?.(given), code);
    await expect(page.getByLabel("Your name")).toBeVisible({ timeout: 2000 });
  }).toPass();
  await page.getByLabel("Your name").fill("Reads messages");
  await page.getByLabel("I am 18 or over.").check();
  await page.getByRole("button", { name: "Create my account" }).click();
  await page.waitForURL((url) => url.pathname === "/en/account");

  await page.evaluate(() => sessionStorage.setItem("badge", "5"));
  await go(page, "/en/account/settings");
  await page
    .locator("[data-sign-out]")
    .first()
    .evaluate((button: HTMLElement) => button.click());
  await page.waitForURL((url) => url.pathname === "/en");
  expect(await page.evaluate(() => sessionStorage.getItem("badge"))).toBe("0");
});

test("the letters that were typed are marked in what was found", async ({ page }) => {
  await go(page, "/en");
  await page.locator("#home-place").pressSequentially("Shank");
  await expect(page.locator(".suggest [role=option]").first()).toContainText(/shank/i);
  const marked = () =>
    page.evaluate(() =>
      [...(CSS.highlights.get("typed") ?? [])].map((range) => (range as Range).toString().toLowerCase()),
    );
  await expect.poll(marked).toContain("shank");
});

test.describe("signed in", () => {
  test.use({ storageState: stateOf("owner") });

  test("the icon of the site shows the number of new notices", async ({ page }) => {
    await page.addInitScript(() => {
      navigator.setAppBadge = async (unread = -1) => {
        document.documentElement.dataset.badge = String(unread);
      };
    });
    await go(page, "/en");
    const link = page.locator("a[data-account]").first();
    await expect(link).toHaveText(/My account/);
    await expect(page.locator("html")).toHaveAttribute("data-badge", /^\d+$/);
    const shown = (await link
      .locator("[data-unread][aria-hidden]")
      .textContent({ timeout: 500 })
      .catch(() => "0"))!;
    await expect(page.locator("html")).toHaveAttribute("data-badge", shown);
  });

  test("the connection closes with the page and comes back with it", async ({ page }) => {
    const opened: { closed: boolean }[] = [];
    page.on("websocket", (socket) => {
      const one = { closed: false };
      opened.push(one);
      socket.on("close", () => {
        one.closed = true;
      });
    });
    await go(page, "/en");
    await expect.poll(() => opened.length).toBe(1);
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await expect.poll(() => opened[0]!.closed).toBe(true);
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await expect.poll(() => opened.length).toBe(2);
    expect(opened[1]!.closed).toBe(false);
  });
});

test("other sites get our pictures and no hold of our pages", async ({ page }) => {
  const headers = async (path: string) => (await page.request.get(path)).headers();
  const [html, icon, picture, api] = await Promise.all(
    ["/en", "/sw.js", "/photos/door-800.avif", "/v1/features"].map(headers),
  );
  expect(html!["cross-origin-opener-policy"]).toBe("same-origin-allow-popups");
  for (const one of [html, icon, api]) expect(one!["cross-origin-resource-policy"]).toBe("same-origin");
  expect(picture!["cross-origin-resource-policy"]).toBeUndefined();
});
