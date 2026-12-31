import { expect, type Page, test } from "@playwright/test";
import { asksItself, fits, stateOf } from "./people";

test.use(asksItself);

// Money is answered here: the fee is off in these tests, and the server has tests of its own for it.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const later = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

async function answer(page: Page, path: string, method: string, reply: unknown) {
  const sent: unknown[] = [];
  await page.route(
    (url) => url.pathname === `/v1${path}`,
    (route) => {
      if (route.request().method() !== method) return route.fallback();
      if (method !== "GET") sent.push(route.request().postDataJSON());
      return route.fulfill({ json: reply });
    },
  );
  return sent;
}

test.describe("a seller", () => {
  test.use({ storageState: stateOf("owner") });

  test("sees the whole price before paying, sponsors a listing and gets money back", async ({ page }) => {
    const place = (n: number, more: object) => ({
      id: id(n),
      offerId: id(n + 50),
      typedAddress: `Flat ${n}`,
      offerStatus: "live",
      sponsored: false,
      sponsoredUntil: null,
      free: false,
      worth: 19_900,
      stays: false,
      daysWaiting: 0,
      paidUntil: later(12),
      stoppedAt: null,
      moves: 0,
      canEnd: false,
      ...more,
    });
    await answer(page, "/me/places", "GET", {
      start: later(-40),
      graceDays: 3,
      moves: 2,
      places: [
        place(1, { canEnd: true }),
        place(2, { offerStatus: "closed" }),
        place(3, { paidUntil: later(-2) }),
        place(4, { paidUntil: null, daysWaiting: 30, sponsored: true }),
        place(5, { sponsored: true, sponsoredUntil: later(5), canEnd: true, stays: true }),
        place(6, { free: true }),
      ],
      waiting: [
        {
          offerId: id(90),
          typedAddress: "House 90",
          status: "paused",
          closedReason: "unpaid",
          sponsoredPaise: 10_000,
          tiers: [{ from: 1, paise: 19_900 }],
        },
        {
          offerId: id(91),
          typedAddress: "Dear 91",
          status: "paused",
          closedReason: null,
          sponsoredPaise: 0,
          tiers: [{ from: 1, paise: 90_000 }],
        },
      ],
    });
    const line = { placeId: null, days: 12, sponsored: true, others: 4 };
    const quotes = await answer(page, "/me/places/quote", "POST", {
      lines: [{ ...line, offerId: id(90), typedAddress: "House 90", paise: 9_000 }],
      total: 10_620,
      taxPercent: 18,
    });
    const orders = await answer(page, "/me/places/orders", "POST", { payment: { id: id(7) } });
    await answer(page, `/me/places/${id(1)}`, "DELETE", { refundPaise: 19_900 });
    const moved = await answer(page, `/me/places/${id(2)}/listing`, "PUT", {});

    await page.goto("/en/account/places");
    await expect(page.getByText("The checks are done. It is shown once its place is paid")).toBeVisible();
    await expect(page.getByText("30 paid days begin when the listing goes live.")).toBeVisible();
    await expect(page.getByText(/^Ended on/)).toBeVisible();
    await expect(page.getByText(/Sponsored until/)).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Sponsored for all of its days Flat 5" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Take back the last payment" })).toBeVisible();
    await expect(page.getByText("Listing it is free now.")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Pay for more days Flat 6" })).toHaveCount(0);
    await fits(page);

    await page.getByRole("checkbox", { name: "Pay for a place House 90" }).check();
    await page.getByRole("checkbox", { name: "Sponsored House 90" }).check();
    await expect(page.getByText("Total ₹106.20")).toBeVisible();
    await expect(page.getByText("with 18% GST")).toBeVisible();
    await expect(page.getByText(/^4 other sponsored listings/)).toBeVisible();
    expect(quotes.at(-1)).toEqual({ wishes: [{ offerId: id(90), sponsored: true }] });
    await page.getByRole("button", { name: "Go on to pay" }).click();
    await expect(page.getByRole("button", { name: "Go to the payment page" })).toBeVisible();
    expect(orders).toEqual([{ wishes: [{ offerId: id(90), sponsored: true }], total: 10_620 }]);
    await fits(page);

    // A place serves no listing that costs more than it.
    await expect(page.getByLabel("Use it for").getByRole("option", { name: "Dear 91" })).toHaveCount(0);
    await page.getByLabel("Use it for").selectOption(id(90));
    await expect.poll(() => moved).toEqual([{ offerId: id(90) }]);
    await page.getByRole("button", { name: "End it and get the money back" }).click({ delay: 750 });
    await expect(page.getByText("₹199 goes back to you.")).toBeVisible();
  });
});

test("the page about prices says that listing is free now, in both languages", async ({ page }) => {
  await page.goto("/en/listing-prices");
  await expect(page.getByText(/^Listing is free now/)).toBeVisible();
  await fits(page);
  await page.goto("/hi/listing-prices");
  await expect(page.getByText(/^लिस्टिंग अभी मुफ़्त है/)).toBeVisible();
  await fits(page);
});

test.describe("an administrator", () => {
  test.use({ storageState: stateOf("admin") });

  test("adds a price with its steps and ends it", async ({ page }, info) => {
    // A price far above any home, so that no listing of another test falls under it.
    const from = String(90_00_00_000 + info.workerIndex * 1000 + info.repeatEachIndex);
    await page.goto("/en/staff/listing-fees");
    await expect(page.getByText(/It cannot begin before a payment company is connected/)).toBeVisible();
    await page.getByLabel("Price of the property from (₹)").fill(from);
    await page.getByLabel("Row 1, price").fill("50");
    await page.getByLabel("Reason", { exact: true }).last().fill("Prices of the plan");
    const form = page.locator("form").filter({ hasText: "New price" });
    await form.getByLabel("Reason").fill("Prices of the plan");
    await form.getByRole("button", { name: "Save the price" }).click();
    await expect(form.getByRole("alert")).toBeVisible();
    await form.getByLabel("Row 1, price").fill("199");
    await form.getByRole("button", { name: "Save the price" }).click();
    const row = page.getByRole("listitem").filter({ hasText: "2: ₹125" }).first();
    await expect(row).toContainText("1: ₹199");
    await fits(page);
    await row.getByLabel("Reason").fill("Only a test");
    await row.getByRole("button", { name: "End this price" }).click();
    await expect(row).toHaveCount(0);
  });
});
