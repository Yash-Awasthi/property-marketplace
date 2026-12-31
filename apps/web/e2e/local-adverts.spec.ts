import { expect, test } from "@playwright/test";
import { close, daysAhead, digits, fits, go, newPerson, phone, pictures, see, staffPage, stateOf } from "./people";
import { allowAdverts } from "./stack";

// The switches are the same for everybody.
test.describe.configure({ mode: "serial" });

test("a local business is approved, advertises near a place, and a click opens its page", async ({ browser }) => {
  test.skip(test.info().project.name !== "desktop", "The switch for adverts is one for all projects");
  test.setTimeout(180_000);
  await allowAdverts(true);
  const name = `Rang Painters ${digits(5)}`;
  const headline = `Walls like new ${digits(5)}`;
  const owner = await newPerson(browser, "Painter", { slow: false });
  const { page } = owner;
  await go(page, "/en/account/business");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Kind", { exact: true }).selectOption("painter");
  await page.getByLabel("What you offer").fill("Call 98260 12345 for paint.");
  await page.getByRole("button", { name: "Save the business" }).click();
  await see(page.getByLabel("What you offer")).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("What you offer").fill("We paint houses inside and outside.");
  await page.getByRole("button", { name: "Save the business" }).click();
  await see(page.getByText("An administrator looks at it.")).toBeVisible();
  await fits(page);

  const admin = await staffPage(browser, "/en/staff/businesses", stateOf("admin"));
  const business = admin.getByRole("listitem").filter({ hasText: name });
  await business.getByLabel("Reason", { exact: true }).fill("A real business in the city");
  await business.getByRole("button", { name: "Approve" }).click();
  await see(business).toHaveCount(0);

  await page.reload({ waitUntil: "networkidle" });
  await page.getByLabel("Headline").fill(headline);
  await page.getByLabel("One sentence").fill("Two rooms in one day, with the paint.");
  await page.getByLabel("Picture, if you want").setInputFiles(await pictures(page, 1));
  await expect(page.getByRole("option", { name: "The website (add it above)" })).toBeDisabled();
  const found = page.waitForResponse((reply) => /\/v1\/localities.*Ambikapur/i.test(decodeURIComponent(reply.url())));
  await page.getByRole("combobox", { name: /locality or village/i }).pressSequentially("Ambikapur");
  const { items } = await (await found).json();
  await page
    .getByRole("option", { name: /Ambikapur/ })
    .first()
    .click();
  await page.getByRole("slider").fill("12");
  await expect(page.getByText("12 km around")).toBeVisible();
  await see(page.getByText(/times in the last seven days/)).toBeVisible();
  if (!process.env.MAP_KEY) {
    await page.getByText("Choose a point on the map").click();
    await page.getByRole("button", { name: "Move north" }).click();
    await page.getByRole("button", { name: "Add the point in the middle" }).click();
    await expect(page.getByText("Point 1: 3 km around")).toBeVisible();
    await expect(page.getByRole("button", { name: "Show Point 1" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Remove Point 1" }).click();
  }
  await page.getByLabel("Budget (₹), at least 100").fill("500");
  await page.getByLabel("From", { exact: true }).fill(daysAhead(-1));
  await page.getByLabel("To", { exact: true }).fill(daysAhead(20));
  await fits(page);
  await page.getByRole("button", { name: "Save the advert" }).click();
  await see(page.getByText(/send it for approval/)).toBeVisible();
  const own = page.getByRole("listitem").filter({ hasText: headline });
  await own.getByRole("button", { name: "Send it for approval" }).click();
  await see(own.getByRole("button", { name: "Send it for approval" })).toHaveCount(0);

  const reviewer = await staffPage(browser, "/en/staff/campaigns");
  const advert = reviewer.getByRole("listitem").filter({ hasText: headline });
  await expect(advert).toContainText("Ambikapur, 12 km");
  await advert.getByLabel("Reason", { exact: true }).fill("Fits the rules");
  await advert.getByRole("button", { name: "Run it" }).click();
  await see(advert).toHaveCount(0);

  const visitor = await phone(browser, { slow: false });
  const seen = visitor.waitForResponse((reply) => reply.url().endsWith("/seen"));
  await go(visitor, `/en/locality/${items[0].id}`);
  const card = visitor.locator("[data-advert]").filter({ hasText: headline });
  // The adverts take turns until somebody stops them.
  const keep = async () => {
    await expect(card).toBeVisible({ timeout: 15_000 });
    await visitor.getByRole("button", { name: "Stop the change of adverts" }).first().click();
  };
  await keep();
  await expect(card).toContainText(`Advert, ${name}, Painters`);
  const image = card.locator("img");
  await expect(image).toHaveAttribute("srcset", /advert-480\.webp 480w/);
  await expect.poll(() => image.evaluate((it: HTMLImageElement) => it.naturalWidth)).toBeGreaterThan(0);
  await card.scrollIntoViewIfNeeded();
  expect((await seen).ok()).toBe(true);
  await fits(visitor);
  await card.getByRole("button", { name: "More about them" }).click();
  await visitor.waitForURL(/\/en\/business\//);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(name);
  await fits(visitor);
  // On the first page it goes when it is closed, and is there again on the next visit.
  await visitor.context().addCookies([{ name: "city", value: items[0].id, url: new URL(visitor.url()).origin }]);
  await go(visitor, "/en");
  await keep();
  await fits(visitor);
  await visitor.getByRole("button", { name: "Close this advert" }).click();
  await expect(card).toHaveCount(0);
  await go(visitor, "/en");
  await expect(card).toHaveCount(1);
  await go(visitor, "/en/services?category=painter");
  await expect(visitor.getByRole("link", { name })).toBeVisible();
  await fits(visitor);
  await go(visitor, "/en/services?category=solar");
  await expect(visitor.getByText("No business advertises here now.")).toBeVisible();
  await close(owner, admin, reviewer, visitor);
});

test("an administrator opens the places for adverts, and each offers itself while it is empty", async ({ browser }) => {
  test.skip(test.info().project.name !== "desktop", "The switch for adverts is one for all projects");
  await allowAdverts(true);
  const admin = await staffPage(browser, "/en/staff/switches", stateOf("admin"));
  const visitor = await browser.newContext({ viewport: { width: 1760, height: 900 } }).then((it) => it.newPage());
  await visitor.goto("/en");
  await expect(visitor.locator("[data-side], [data-popup]")).toHaveCount(0);
  const turn = async (name: string, to: "on" | "off") => {
    const place = admin.getByRole("listitem").filter({ hasText: name });
    await place.getByText("Change", { exact: true }).click();
    await place.getByLabel("Reason", { exact: true }).fill("Trying the places");
    await place.getByRole("button", { name: `Switch ${to}` }).click();
    await see(place.getByText(to === "on" ? "On" : "Off", { exact: true })).toBeVisible();
  };
  await turn("Beside the page", "on");
  await turn("Window on the first page", "on");
  await visitor.goto("/en");
  const popup = visitor.getByRole("dialog");
  await expect(popup.getByText("Your ad can be here")).toBeVisible();
  await popup.getByRole("button", { name: "Close" }).click();
  await expect(popup).toBeHidden();
  const [left, right, text] = await Promise.all(
    ["[data-side=left]", "[data-side=right]", "main h2:visible"].map((part) =>
      visitor.locator(part).first().boundingBox(),
    ),
  );
  expect(left!.x).toBeGreaterThanOrEqual(0);
  expect(left!.x + left!.width).toBeLessThan(text!.x);
  expect(right!.x + right!.width).toBeLessThanOrEqual(1760);
  // An advert stands beside each row of boxes and is as high as the row.
  const row = visitor.locator("main ul:has(+ [data-side])").first();
  const beside = visitor.locator("[data-side=left] [data-show]").first();
  const [box, advert] = await Promise.all([row.locator("li").first().boundingBox(), beside.boundingBox()]);
  expect(advert!.y).toBeCloseTo(box!.y, 0);
  expect(advert!.height).toBeCloseTo(box!.height, 0);
  await visitor
    .locator("[data-side=left]")
    .getByRole("link", { name: /Your ad can be here/ })
    .first()
    .click();
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Advertise your business");
  // Coming back from another page of the site does not open it again, loading the page does.
  await visitor.getByRole("link", { name: "Naksha" }).first().click();
  await visitor.waitForURL(/\/en$/);
  await visitor.waitForTimeout(3000);
  await expect(popup).toBeHidden();
  await visitor.reload();
  await expect(popup).toBeVisible();
  await turn("Beside the page", "off");
  await turn("Window on the first page", "off");
  await visitor.context().close();
  await close(admin);
});
