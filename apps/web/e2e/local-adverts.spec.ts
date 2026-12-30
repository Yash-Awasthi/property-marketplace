import { expect, test } from "@playwright/test";
import { close, daysAhead, digits, fits, go, newPerson, phone, see, staffPage, stateOf } from "./people";
import { allowAdverts, payAdvert } from "./stack";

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
  await see(page.getByText(/It is checked once it is paid/)).toBeVisible();
  await payAdvert(headline);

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
  await expect(card).toContainText(`Advert, ${name}, Painters`);
  await card.scrollIntoViewIfNeeded();
  expect((await seen).ok()).toBe(true);
  await fits(visitor);
  await card.getByRole("button", { name: "More about them" }).click();
  await visitor.waitForURL(/\/en\/business\//);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(name);
  await fits(visitor);
  // On the first page one advert at most, and none for a month after it was closed.
  await visitor.context().addCookies([{ name: "city", value: items[0].id, url: new URL(visitor.url()).origin }]);
  await go(visitor, "/en");
  await expect(card).toBeVisible();
  await fits(visitor);
  await visitor.getByRole("button", { name: "Close this advert" }).click();
  await expect(card).toHaveCount(0);
  await go(visitor, "/en");
  await expect(card).toHaveCount(0);
  await go(visitor, "/en/services?category=painter");
  await expect(visitor.getByRole("link", { name })).toBeVisible();
  await fits(visitor);
  await go(visitor, "/en/services?category=solar");
  await expect(visitor.getByText("No business advertises here now.")).toBeVisible();
  await close(owner, admin, reviewer, visitor);
});
