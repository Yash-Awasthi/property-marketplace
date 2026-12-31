import { expect, type Page, test } from "@playwright/test";
import { answers, inTurn, refusal } from "./answers";
import { asksItself, stateOf } from "./people";

const DEVICE = { endpoint: "https://push.example/1", keys: { p256dh: "key", auth: "word" } };

/** A test browser has no company that delivers notices, so this stands in for it. What is allowed stays over pages. */
async function device(page: Page, says: "granted" | "denied" = "granted") {
  await page.addInitScript(
    ([kept, answer]) => {
      const on = () => localStorage.getItem("tried-push") === "on";
      const subscription = {
        endpoint: kept.endpoint,
        toJSON: () => kept,
        unsubscribe: async () => {
          localStorage.setItem("tried-push", "off");
          return true;
        },
      };
      const registration = {
        pushManager: {
          getSubscription: async () => (on() ? subscription : null),
          subscribe: async () => {
            localStorage.setItem("tried-push", "on");
            return subscription;
          },
        },
      };
      const worker = navigator.serviceWorker;
      Object.defineProperty(worker, "getRegistration", { value: async () => registration });
      Object.defineProperty(worker, "register", { value: async () => registration });
      Object.defineProperty(worker, "ready", { get: () => Promise.resolve(registration) });
      Object.defineProperty(Notification, "permission", { get: () => (on() ? "granted" : "default") });
      Notification.requestPermission = async () => answer;
    },
    [DEVICE, says] as const,
  );
}
/** Nothing while the page is just being left. */
const isOn = (page: Page) => page.evaluate(() => localStorage.getItem("tried-push")).catch(() => null);
const FEATURES = async (page: Page) => ({
  ...(await (await page.request.get("/v1/features")).json()),
  pushKey: "BKey",
});

test.describe("signed in", () => {
  test.use({ ...asksItself, storageState: stateOf("buyer") });

  test("a device is allowed once, says so again in a new tab, and is forgotten on signing out", async ({ page }) => {
    await device(page);
    const sent = await answers(page, {
      "GET /features": await FEATURES(page),
      "POST /me/push-subscriptions": null,
      "DELETE /me/push-subscriptions": null,
      "DELETE /auth/sessions/current": null,
    });
    await page.goto("/en/account/settings");
    await page.getByRole("button", { name: "Allow notices in this browser" }).click();
    await expect.poll(() => isOn(page)).toBe("on");
    await expect(page.getByRole("button", { name: "Allow notices in this browser" })).toHaveCount(0);
    expect(sent.filter(([name]) => name.startsWith("POST /me/push"))).toEqual([
      ["POST /me/push-subscriptions", DEVICE],
    ]);

    await page
      .getByRole("button", { name: /^Sign out$/ })
      .first()
      .click();
    // The server hears of the device before the session ends, and the device forgets the notices.
    await expect.poll(() => isOn(page)).toBe("off");
    const ends = sent.map(([name]) => name).filter((name) => name.startsWith("DELETE"));
    expect(ends).toEqual(["DELETE /me/push-subscriptions", "DELETE /auth/sessions/current"]);
  });

  test("a person who says no to notices is not asked in a circle", async ({ page }) => {
    await device(page, "denied");
    const sent = await answers(page, { "GET /features": await FEATURES(page) });
    await page.goto("/en/account/settings");
    await page.getByRole("button", { name: "Allow notices in this browser" }).click();
    await expect(page.getByRole("button", { name: "Allow notices in this browser" })).toHaveCount(0);
    expect(sent).toEqual([]);
  });

  test("a changed privacy notice comes first, and one agrees or leaves", async ({ page }) => {
    const me = await (await page.request.get("/v1/me")).json();
    const sent = await answers(page, {
      "GET /me": () => ({ ...me, noticeNeeded: !sent.length }),
      "POST /me/consents": {},
    });
    await page.goto("/en/account/saved");
    await expect(page.getByRole("heading", { name: "Our privacy notice" })).toBeVisible();
    // The right to a copy or to go does not wait for the yes.
    await expect(page.getByRole("link", { name: /get a copy of your data/ })).toBeVisible();
    await page.getByRole("button", { name: "I have read it and agree" }).click();
    await expect(page.getByRole("heading", { name: "Our privacy notice" })).toHaveCount(0);
    expect(sent).toEqual([["POST /me/consents", { purpose: "service", given: true }]]);
  });

  test("who does not agree signs out, and a fault on the way is told", async ({ page }) => {
    const me = await (await page.request.get("/v1/me")).json();
    await answers(page, {
      "GET /me": { ...me, noticeNeeded: true },
      "DELETE /auth/sessions/current": inTurn(refusal(500, "BROKEN", "It broke."), null),
    });
    await page.goto("/en/account/saved");
    // The menu of the account has one too.
    const leave = page.locator("astro-island").getByRole("button", { name: "Sign out" });
    await leave.click();
    await expect(page.getByText("It broke.")).toBeVisible();
    await expect(page).toHaveURL(/\/en\/account\/saved$/);
    await leave.click();
    await page.waitForURL("**/en");
  });
});

test.describe("the hint to keep the site on the phone", () => {
  test.use(asksItself);

  const hint = (page: Page) => page.getByRole("complementary", { name: "Hear about it on your phone" });
  /** What the site does after somebody saved, searched or asked for something. */
  const useful = (page: Page) => page.evaluate(() => void dispatchEvent(new Event("useful-act")));
  const offer = (page: Page, outcome: string) =>
    page.evaluate((chosen) => {
      const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
        prompt: async () => void localStorage.setItem("prompted", "yes"),
        userChoice: Promise.resolve({ outcome: chosen }),
      });
      dispatchEvent(event);
    }, outcome);

  test("offers what this device can do, and nothing again for two months after a no", async ({ page }) => {
    await device(page);
    await answers(page, { "GET /features": await FEATURES(page) });
    await page.goto("/en", { waitUntil: "networkidle" });
    await useful(page);
    await expect(hint(page).getByRole("button", { name: "Allow notices" })).toBeVisible();
    // The browser has not offered to install the site.
    await expect(hint(page).getByRole("button", { name: "Put on the home screen" })).toHaveCount(0);
    await hint(page).getByRole("button", { name: "Not now" }).click();
    await expect(hint(page)).toHaveCount(0);
    await page.reload({ waitUntil: "networkidle" });
    await useful(page);
    await page.waitForTimeout(500);
    await expect(hint(page)).toHaveCount(0);
    await page.evaluate(() => localStorage.setItem("install-later", String(Date.now() - 61 * 86_400_000)));
    await useful(page);
    await expect(hint(page)).toBeVisible();
  });

  test("goes when the site was installed and nothing else is left to offer", async ({ page }) => {
    await answers(page, { "GET /features": { ...(await FEATURES(page)), pushKey: null } });
    await page.goto("/en", { waitUntil: "networkidle" });
    await offer(page, "accepted");
    await useful(page);
    await hint(page).getByRole("button", { name: "Put on the home screen" }).click();
    await expect(hint(page)).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("prompted"))).toBe("yes");
  });

  test("on an iPhone says how, because the browser there does not ask", async ({ browser }) => {
    const context = await browser.newContext({
      baseURL: process.env.E2E_URL,
      serviceWorkers: "block",
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    await page.goto("/en", { waitUntil: "networkidle" });
    await useful(page);
    await expect(hint(page).getByText("tap Share, then Add to Home Screen")).toBeVisible();
    await context.close();
  });

  test("a device that can do neither is left alone", async ({ page }) => {
    await answers(page, { "GET /features": { ...(await FEATURES(page)), pushKey: null } });
    await page.goto("/en", { waitUntil: "networkidle" });
    await useful(page);
    await page.waitForTimeout(500);
    await expect(hint(page)).toHaveCount(0);
  });
});

test.describe("the shape of a page that is on its way", () => {
  const shape = (page: Page) => page.locator("[data-meanwhile]");
  /** The script for the next page comes with the first sign of a reader. */
  const wake = async (page: Page) => {
    await page.mouse.move(5, 5);
    await page.mouse.move(50, 60);
    await page.waitForLoadState("networkidle");
  };
  test.use({ serviceWorkers: "block" });

  test("a pressed card gives its price and photo to the page that comes", async ({ page }) => {
    // What the browser fetches ahead does not pass through the test, and would be there at once.
    await page.route("**/next-page.json", (route) => route.abort());
    await page.route(/\/en\/property\//, async (route) => {
      await new Promise((done) => setTimeout(done, 1000));
      return route.continue();
    });
    // While a page is being left the test cannot look into it, so the page itself writes down what it shows.
    await page.addInitScript(() => {
      new MutationObserver((changes) => {
        for (const added of changes.flatMap((change) => [...change.addedNodes])) {
          if (!(added instanceof HTMLElement) || added.dataset.meanwhile === undefined) continue;
          const bone = (name: string) => added.querySelector<HTMLElement>(`[data-bone="${name}"]`);
          const shown = {
            title: bone("title")?.textContent,
            photo: bone("photo")?.style.backgroundImage,
            status: added.querySelector("[role=status]")?.ariaLabel,
          };
          sessionStorage.setItem("meanwhile", JSON.stringify(shown));
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto("/en/search", { waitUntil: "networkidle" });
    const card = page.locator("[data-card]").first();
    await wake(page);
    const price = await card.locator("[data-price]").textContent();
    const photo = await card.locator("[data-photo] img").evaluate((image: HTMLImageElement) => image.currentSrc);
    await card.getByRole("link").first().click();
    await page.waitForURL(/\/en\/property\//);
    const shown = await page.evaluate(() => sessionStorage.getItem("meanwhile"));
    expect(JSON.parse(shown!)).toEqual({ title: price, photo: `url("${photo}")`, status: "Loading" });
    await expect(shape(page)).toHaveCount(0);
  });

  test("only a press that leaves this page for another of the site shows one", async ({ page }) => {
    await page.goto("/en/tools", { waitUntil: "networkidle" });
    await wake(page);
    /** Presses a link like this one. The page itself stays, so that what the press shows can be seen. */
    const press = async (
      attributes: Record<string, string>,
      keys: Omit<MouseEventInit, "relatedTarget" | "view"> = {},
    ) => {
      await page.evaluate(
        ([set, held]) => {
          const link = document.createElement("a");
          for (const [name, value] of Object.entries(set)) link.setAttribute(name, value);
          document.body.append(link);
          addEventListener("click", (event) => event.preventDefault(), { once: true });
          link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...held }));
          link.remove();
        },
        [attributes, keys] as const,
      );
      await page.waitForTimeout(400);
    };
    const href = "/en/search";
    await press({ href, target: "_blank" });
    await press({ href, download: "" });
    await press({ href: "/en/tools#emi" });
    await press({ href: "https://elsewhere.example/en/search" });
    for (const key of ["ctrlKey", "metaKey", "shiftKey", "altKey"]) await press({ href }, { [key]: true });
    await expect(shape(page)).toHaveCount(0);
    await press({ href });
    await expect(shape(page)).toHaveCount(1);
  });
});
