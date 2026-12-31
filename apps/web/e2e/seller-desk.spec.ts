import { expect, type Page, test } from "@playwright/test";
import { AT, answers, id, inTurn, refusal } from "./answers";
import { asksItself, stateOf } from "./people";

test.use({ ...asksItself, storageState: stateOf("owner") });

// The lists of a seller at work. They are answered here, so that every state of a row can be seen.

const box = (page: Page, text: string) => page.locator("li").filter({ hasText: text });

test.describe("enquiries", () => {
  const lead = (n: number, some: object = {}) => ({
    id: id(n),
    state: "new",
    closedReason: null,
    byHand: false,
    waits: false,
    since: AT,
    buyerName: `Buyer ${n}`,
    sellerId: id(90),
    sellerName: "Ravi",
    typedAddress: `House ${n}`,
    type: "home",
    intent: "rent",
    pricePaise: 1_500_000,
    remindAt: null,
    notes: 0,
    ...some,
  });
  const people = [
    { id: id(90), name: "Ravi" },
    { id: id(91), name: "Meena" },
  ];
  const some = (items: object[], next: string | null = null) => ({ items, next, waiting: 3, people });

  test("the filters are asked of the server, and a further page keeps them", async ({ page }) => {
    await answers(page, {
      "GET /leads": some([lead(1), lead(2)]),
      "GET /leads?waits=1": some([lead(1)]),
      "GET /leads?waits=1&state=visit": some([]),
      [`GET /leads?state=visit&responsible=${id(91)}`]: some([lead(3)], "a b"),
      "GET /leads?state=visit": some([lead(4)]),
      [`GET /leads?state=visit&responsible=${id(91)}&after=a%20b`]: some([lead(5)]),
    });
    await page.goto("/en/account/leads");
    await expect(page.getByRole("link", { name: /^Buyer/ })).toHaveCount(2);
    const waits = page.getByRole("button", { name: "Waits for us (3)" });
    await waits.click();
    await expect(page.getByRole("link", { name: /^Buyer/ })).toHaveText(["Buyer 1"]);
    await page.getByLabel("Which state").selectOption("visit");
    await expect(page.getByText("No enquiry matches. Change the filter.")).toBeVisible();
    await waits.click();
    await expect(waits).toHaveAttribute("aria-pressed", "false");
    await page.getByLabel("Who is responsible").selectOption({ label: "Meena" });
    await expect(page.getByRole("link", { name: /^Buyer/ })).toHaveText(["Buyer 3"]);
    await page.getByRole("button", { name: "Show more" }).click();
    await expect(page.getByRole("link", { name: /^Buyer/ })).toHaveText(["Buyer 3", "Buyer 5"]);
    await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);
  });

  test("without an enquiry the page says how they come", async ({ page }) => {
    await answers(page, { "GET /leads": { items: [], next: null, waiting: 0, people: [people[0]] } });
    await page.goto("/en/account/leads");
    await expect(page.getByText("No enquiries yet.")).toBeVisible();
    // One person has nobody to choose between.
    await expect(page.getByLabel("Who is responsible")).toHaveCount(0);
  });

  test("a state set by hand holds until it follows the chat again", async ({ page }) => {
    const path = `/leads/${id(1)}/state`;
    const sent = await answers(page, {
      "GET /leads": some([lead(1, { waits: true })]),
      [`PUT ${path}`]: { state: "closed", closedReason: "sold" },
      [`DELETE ${path}`]: null,
    });
    await page.goto("/en/account/leads");
    await expect(page.getByText("Waits since 15 Jan 2026")).toBeVisible();
    await expect(page.getByText("₹15,000 a month")).toBeVisible();
    const save = page.getByRole("button", { name: "Save", exact: true });
    await expect(save).toHaveCount(0);
    await page.getByLabel("State of Buyer 1").selectOption("closed");
    // A closed enquiry needs its reason: the form does not leave without it.
    await save.click();
    expect(sent).toEqual([]);
    await page.getByLabel("Why it is closed").selectOption("sold");
    await save.click();
    await expect(save).toHaveCount(0);
    await expect(page.getByText("Waits since")).toHaveCount(0);
    await page.getByRole("button", { name: "Let the state follow the chat again" }).click();
    await expect(page.getByRole("button", { name: "Let the state follow the chat again" })).toHaveCount(0);
    expect(sent).toEqual([
      [`PUT ${path}`, { state: "closed", closedReason: "sold" }],
      [`DELETE ${path}`, null],
    ]);
  });

  test("a note with a reminder in India time is added, done and deleted", async ({ page }) => {
    const note = (n: number, more: object = {}) => ({
      id: id(n),
      body: `Note ${n}`,
      remindAt: null,
      doneAt: null,
      createdAt: AT,
      author: "Ravi",
      ...more,
    });
    const at = "2027-03-05T04:30:00.000Z";
    const notes = `/leads/${id(1)}/notes`;
    const sent = await answers(page, {
      "GET /leads": some([lead(1)]),
      [`GET ${notes}`]: inTurn(
        { items: [] },
        { items: [note(5, { remindAt: at })] },
        { items: [note(5, { remindAt: at, doneAt: AT })] },
        { items: [] },
      ),
      [`POST ${notes}`]: note(5),
      [`POST /leads/notes/${id(5)}/done`]: {},
      [`DELETE /leads/notes/${id(5)}`]: null,
    });
    await page.goto("/en/account/leads");
    await page.getByText("Notes and reminder").click();
    await expect(page.getByText("The buyer never sees these notes.")).toBeVisible();
    await page.getByLabel("New note").fill("Call the bank");
    await page.getByLabel("Remind me on (optional)").fill("2027-03-05T10:00");
    await page.getByRole("button", { name: "Add note" }).click();
    await expect(page.getByText("Notes (1)")).toBeVisible();
    await expect(page.getByLabel("New note")).toHaveValue("");
    await expect(page.getByText(/^Reminder: Fri, 5 Mar,?( 2027,)? 10:00/)).toBeVisible();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.getByText(/\(done\)/)).toBeVisible();
    await expect(page.getByText(/^Reminder:/)).toHaveCount(0);
    await page.getByRole("button", { name: "Delete note" }).click();
    await expect(page.getByText("Notes and reminder")).toBeVisible();
    expect(sent).toEqual([
      [`POST ${notes}`, { body: "Call the bank", remindAt: at }],
      [`POST /leads/notes/${id(5)}/done`, {}],
      [`DELETE /leads/notes/${id(5)}`, null],
    ]);
  });
});

test.describe("deals", () => {
  const deal = (n: number, some: object = {}) => ({
    id: id(n),
    offerId: id(n + 50),
    offerStatus: "live",
    reason: "sold",
    mine: true,
    other: `Person ${n}`,
    sellerSaid: null,
    buyerSaid: null,
    byPaper: false,
    counts: false,
    createdAt: AT,
    type: "home",
    nameEn: `Colony ${n}`,
    nameHi: null,
    paper: null,
    ...some,
  });
  const trust = { deals: 1, byPaper: false, verified: false };

  test("each side is asked its own question, and only while it is open", async ({ page }) => {
    await answers(page, {
      "GET /me/deals": {
        trust,
        items: [
          deal(1),
          deal(2, { mine: false, sellerSaid: "yes" }),
          deal(3, { mine: false, sellerSaid: "yes", reason: "let" }),
          deal(4, { mine: false, sellerSaid: "no" }),
          deal(5, { sellerSaid: "yes", buyerSaid: "yes", counts: true, byPaper: true }),
        ],
      },
    });
    await page.goto("/en/account/deals");
    await expect(page.getByText("1 of 3 confirmed deals.")).toBeVisible();
    await expect(page.getByText("One of them needs a registered deed or agreement.")).toBeVisible();
    await expect(box(page, "Colony 1")).toContainText("Did Person 1 take this property?");
    await expect(box(page, "Colony 2")).toContainText("Did you buy this property?");
    await expect(box(page, "Colony 3")).toContainText("Did you rent this property?");
    await expect(box(page, "Colony 4")).toContainText("No deal");
    await expect(box(page, "Colony 4").getByRole("button")).toHaveCount(0);
    await expect(box(page, "Colony 5")).toContainText("Confirmed");
    await expect(box(page, "Colony 5").getByText("Prove it with a paper")).toHaveCount(0);
  });

  test("a yes of the buyer reminds the seller to close the listing", async ({ page }) => {
    const sent = await answers(page, {
      "GET /me/deals": inTurn({ trust, items: [deal(1)] }, { trust, items: [deal(1, { sellerSaid: "yes" })] }),
      [`POST /me/deals/${id(1)}`]: { closeNow: true },
    });
    await page.goto("/en/account/deals");
    await box(page, "Colony 1").getByRole("button", { name: "Yes", exact: true }).click();
    await expect(page.getByRole("link", { name: "Open the listing" })).toHaveAttribute(
      "href",
      `/en/account/offers/${id(51)}`,
    );
    await expect(box(page, "Colony 1").getByText("Prove it with a paper")).toBeVisible();
    expect(sent).toEqual([[`POST /me/deals/${id(1)}`, { answer: "yes" }]]);
  });

  test("a paper that is being read is not asked for again, a refused one is", async ({ page }) => {
    const said = { sellerSaid: "yes" };
    await answers(page, {
      "GET /me/deals": {
        trust: { deals: 4, byPaper: true, verified: true },
        items: [
          deal(1, { ...said, paper: { result: "pending", note: null } }),
          deal(2, { ...said, paper: { result: "failed", note: "The price is not covered." } }),
        ],
      },
    });
    await page.goto("/en/account/deals");
    await expect(page.getByText("You are a verified seller with 4 confirmed deals.")).toBeVisible();
    await expect(box(page, "Colony 1")).toContainText("Our staff are reading your paper.");
    await expect(box(page, "Colony 1").getByText("Prove it with a paper")).toHaveCount(0);
    await expect(box(page, "Colony 2")).toContainText("The price is not covered.");
    await expect(box(page, "Colony 2").getByText("Prove it with a paper")).toBeVisible();
  });

  test("nothing yet", async ({ page }) => {
    await answers(page, { "GET /me/deals": { trust, items: [] } });
    await page.goto("/en/account/deals");
    await expect(page.getByText("Nothing yet.")).toBeVisible();
    await expect(page.getByText("confirmed deals")).toHaveCount(0);
  });
});

test.describe("visits", () => {
  const visit = (n: number, status: string, some: object = {}) => ({
    id: id(n),
    startsAt: AT,
    status,
    conversationId: id(70),
    propertyId: id(80),
    typedAddress: `House ${n}`,
    otherName: "Asha",
    reviewed: false,
    side: "buyer",
    buyerSaid: null,
    sellerSaid: null,
    answerBy: null,
    ...some,
  });

  test("each state of a visit says what can be done", async ({ page }) => {
    const later = new Date(Date.now() + 86_400_000).toISOString();
    await answers(page, {
      "GET /me/visits": {
        items: [
          visit(1, "proposed"),
          visit(2, "disputed"),
          visit(3, "completed", { reviewed: true }),
          visit(4, "confirmed", { startsAt: later }),
        ],
      },
      "GET /me/reviews": { items: [] },
    });
    await page.goto("/en/account/visits");
    await expect(box(page, "House 1")).toContainText("Nobody accepted this time before it passed.");
    await expect(box(page, "House 2")).toContainText("You two gave different answers.");
    await expect(box(page, "House 3").getByText("Write a review")).toHaveCount(0);
    // Whether it took place is asked only once its time has come.
    await expect(box(page, "House 4").getByRole("button")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Reviews about you" })).toHaveCount(0);
  });

  test("a completed visit is reviewed once, and a review of oneself answered once", async ({ page }) => {
    const about = { id: id(9), rating: 2, body: "Came late to the visit.", reply: null, author: "Kiran" };
    const sent = await answers(page, {
      "GET /me/visits": inTurn(
        { items: [visit(1, "completed")] },
        { items: [visit(1, "completed", { reviewed: true })] },
      ),
      "GET /me/reviews": inTurn({ items: [about] }, { items: [{ ...about, reply: "The road was closed." }] }),
      [`POST /visits/${id(1)}/review`]: { id: id(10) },
      [`POST /reviews/${id(9)}/reply`]: {},
    });
    await page.goto("/en/account/visits");
    await page.getByText("Write a review").click();
    await page.getByLabel("Rating").selectOption({ label: "4 of 5" });
    await page.getByLabel("How was meeting Asha?").fill("Friendly and on time.");
    await page.getByRole("button", { name: "Publish the review" }).click();
    await expect(page.getByText("Write a review")).toHaveCount(0);
    await page.getByLabel("Reply", { exact: true }).fill("The road was closed.");
    await page.getByRole("button", { name: "Publish the reply" }).click();
    await expect(page.getByText("Your reply: The road was closed.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish the reply" })).toHaveCount(0);
    expect(sent).toEqual([
      [`POST /visits/${id(1)}/review`, { rating: 4, body: "Friendly and on time." }],
      [`POST /reviews/${id(9)}/reply`, { reply: "The road was closed." }],
    ]);
  });

  test("a refused review keeps the words and says why", async ({ page }) => {
    await answers(page, {
      "GET /me/visits": { items: [visit(1, "completed")] },
      "GET /me/reviews": { items: [] },
      [`POST /visits/${id(1)}/review`]: refusal(409, "WRONG_STEP", "You have already written one."),
    });
    await page.goto("/en/account/visits");
    await page.getByText("Write a review").click();
    await page.getByLabel("Rating").selectOption("5");
    await page.getByLabel("How was meeting Asha?").fill("Friendly and on time.");
    await page.getByRole("button", { name: "Publish the review" }).click();
    await expect(page.getByText("You have already written one.")).toBeVisible();
    await expect(page.getByLabel("How was meeting Asha?")).toHaveValue("Friendly and on time.");
  });
});

test.describe("one's own property without a listing", () => {
  test("a claim opens the offer that proves it", async ({ page }) => {
    const sent = await answers(page, { [`POST /properties/${id(3)}/claim`]: { id: id(4) } });
    await page.goto(`/en/account/claim/${id(3)}`);
    await page.getByRole("button", { name: "Yes, it is mine" }).click();
    await page.waitForURL(`**/en/account/offers/${id(4)}`);
    expect(sent[0]).toEqual([`POST /properties/${id(3)}/claim`, {}]);
  });

  test("a second claim leads to the first", async ({ page }) => {
    await answers(page, {
      [`POST /properties/${id(3)}/claim`]: refusal(409, "ALREADY_LISTED", "Already here.", { offerId: id(4) }),
    });
    await page.goto(`/en/account/claim/${id(3)}`);
    await page.getByRole("button", { name: "Yes, it is mine" }).click();
    await expect(page.getByText("You already have an offer or a claim for this property.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Open it" })).toHaveAttribute("href", `/en/account/offers/${id(4)}`);
  });
});

test.describe("payments", () => {
  const bill = (n: number, some: object = {}) => ({
    id: id(n),
    amountPaise: 22_500,
    status: "paid",
    invoiceNumber: null,
    createdAt: AT,
    payable: false,
    refunds: [],
    ...some,
  });
  const on = { advertising: false, listingFee: "2026-01-01", payments: true };
  const none = { open: false, items: [] };

  test("an open bill is paid at the payment company, with the name and state of the buyer", async ({ page }) => {
    await page.route("https://pay.example/**", (route) => route.fulfill({ body: "The company" }));
    const sent = await answers(page, {
      "GET /features": on,
      "GET /campaigns": none,
      "GET /me/invoices": { items: [bill(1, { status: "pending", payable: true })] },
      [`POST /payments/${id(1)}/page`]: { url: "https://pay.example/1" },
    });
    await page.goto("/en/account/payments");
    await page.getByRole("button", { name: "Pay", exact: true }).click();
    await page.getByLabel("Name on the invoice").fill("Sagar Homes");
    await page.getByLabel("Your state").selectOption("MH");
    const number = page.getByLabel("GST number, if you have one");
    await number.fill("27abc");
    await page.getByRole("button", { name: "Go to the payment page" }).click();
    // A number of the wrong shape would stand on an invoice that nobody can change.
    expect(sent).toEqual([]);
    await number.fill("27abcde1234f1z5");
    await page.getByRole("button", { name: "Go to the payment page" }).click();
    await page.waitForURL("https://pay.example/1");
    expect(sent).toEqual([
      [`POST /payments/${id(1)}/page`, { name: "Sagar Homes", stateCode: "MH", taxNumber: "27ABCDE1234F1Z5" }],
    ]);
  });

  for (const [status, says] of [
    ["paid", "Your payment arrived."],
    ["failed", "The payment did not go through. Nothing was taken."],
    ["pending", "The payment company has not confirmed the payment yet."],
  ] as const) {
    test(`back from the company: ${status}`, async ({ page }) => {
      await answers(page, {
        "GET /features": on,
        "GET /campaigns": none,
        "GET /me/invoices": inTurn({ items: [bill(1, { status: "pending" })] }, { items: [bill(1, { status })] }),
        [`POST /payments/${id(1)}/refresh`]: { status },
      });
      await page.goto(`/en/account/payments?back=${id(1)}`);
      await expect(page.getByText(says)).toBeVisible();
    });
  }

  test("an answer that never comes is not called a failure", async ({ page }) => {
    await answers(page, {
      "GET /features": on,
      "GET /campaigns": none,
      "GET /me/invoices": { items: [] },
      [`POST /payments/${id(1)}/refresh`]: refusal(502, "TRY_LATER"),
    });
    await page.goto(`/en/account/payments?back=${id(1)}`);
    await expect(page.getByText("We go on asking, you need not pay again.")).toBeVisible();
  });

  test("what was paid before stays in view with the fee switched off", async ({ page }) => {
    await answers(page, {
      "GET /features": { advertising: false, listingFee: null, payments: false },
      "GET /campaigns": none,
      "GET /me/invoices": {
        items: [
          bill(1, { invoiceNumber: "INV-7", refunds: [{ amountPaise: 22_500, status: "done", reason: "x" }] }),
          bill(2, { twice: true, payable: true }),
        ],
      },
    });
    await page.goto("/en/account/payments");
    await expect(page.getByText("There is nothing to pay now.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Invoice INV-7" })).toHaveAttribute(
      "href",
      `/v1/me/invoices/${id(1)}/document`,
    );
    await expect(page.getByText(/^Refund ₹225/)).toBeVisible();
    await expect(page.getByText("This order was paid twice.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Pay", exact: true })).toHaveCount(0);
  });

  test("an old advert is ended by a hold, and that of a business is not here", async ({ page }) => {
    const advert = (n: number, some: object = {}) => ({
      id: id(n),
      businessId: null,
      budgetPaise: 100_000,
      spentPaise: 25_000,
      spentTodayPaise: 0,
      dailyPaise: null,
      views: 12,
      contacts: 1,
      status: "running",
      startsAt: AT,
      endsAt: AT,
      ...some,
    });
    const sent = await answers(page, {
      "GET /features": on,
      "GET /me/invoices": { items: [] },
      "GET /campaigns": inTurn(
        { open: true, items: [advert(1), advert(2, { businessId: id(8), views: 99 })] },
        { open: true, items: [advert(1, { status: "ended" })] },
      ),
      [`PATCH /campaigns/${id(1)}`]: {},
    });
    await page.goto("/en/account/payments");
    await expect(page.getByText("₹250 used of ₹1,000")).toBeVisible();
    await expect(page.getByText("Seen by 99 people.")).toHaveCount(0);
    const end = page.getByRole("button", { name: "End it" });
    await end.focus();
    await page.keyboard.down("Enter");
    await expect.poll(() => sent.length).toBe(1);
    await page.keyboard.up("Enter");
    await expect(end).toHaveCount(0);
    expect(sent).toEqual([[`PATCH /campaigns/${id(1)}`, { status: "ended" }]]);
  });
});

test.describe("the identity check through a company", () => {
  const consent = { version: "v3", text: "I agree that the company checks my card." };
  const me = async (page: Page, checks: object[]) => {
    const real = await (await page.request.get("/v1/me")).json();
    return { ...real, noticeNeeded: false, checks };
  };

  test("nothing starts before the person agrees, and the version they saw is sent", async ({ page }) => {
    await page.route("https://card.example/**", (route) => route.fulfill({ body: "The company" }));
    const sent = await answers(page, {
      "GET /me": await me(page, []),
      "GET /me/identity-check": { open: true, state: "none", consent },
      "POST /me/identity-check": { url: "https://card.example/1", unavailable: false },
    });
    await page.goto("/en/account/settings#identity");
    const start = page.getByRole("button", { name: "Go to the company" });
    await expect(start).toBeDisabled();
    await expect(page.getByRole("heading", { name: "Or send your card to a person" })).toBeVisible();
    await page.getByLabel(consent.text).check();
    await start.click();
    await page.waitForURL("https://card.example/1");
    expect(sent).toEqual([["POST /me/identity-check", { consent: true, consentVersion: "v3" }]]);
  });

  test("a company that does not answer leaves the way through a person", async ({ page }) => {
    await answers(page, {
      "GET /me": await me(page, [{ kind: "identity", state: "waiting", expiresAt: null }]),
      "GET /me/identity-check": inTurn(
        { open: true, state: "waiting", consent },
        { open: true, state: "card_needed", consent },
      ),
      "POST /me/identity-check/refresh": { reached: false },
    });
    await page.goto("/en/account/settings");
    await expect(page.getByText("We are waiting for the answer of the company.")).toBeVisible();
    await page.getByRole("button", { name: "Look for the answer" }).click();
    await expect(page.getByText("A person has to check this.")).toBeVisible();
    await expect(page.getByLabel("Identity card")).toBeAttached();
    await expect(page.getByRole("button", { name: "Go to the company" })).toHaveCount(0);
  });

  for (const [state, says] of [
    ["ends_soon", "Send your card again to renew the check."],
    ["ended", "Send your card again."],
    ["failed", "Send your card again."],
    ["revoked", "Send your card again."],
  ] as const) {
    test(`a check that is ${state} can be made again`, async ({ page }) => {
      await answers(page, {
        "GET /me": await me(page, [{ kind: "identity", state, expiresAt: AT }]),
        "GET /me/identity-check": { open: false, state: "none", consent },
      });
      await page.goto("/en/account/settings");
      await expect(page.getByText(says, { exact: true })).toBeVisible();
      await expect(page.getByLabel("Identity card")).toBeAttached();
      await expect(page.getByRole("button", { name: "Go to the company" })).toHaveCount(0);
    });
  }

  test("a passed check asks for nothing", async ({ page }) => {
    await answers(page, {
      "GET /me": await me(page, [{ kind: "identity", state: "passed", expiresAt: AT }]),
      "GET /me/identity-check": { open: true, state: "none", consent },
    });
    await page.goto("/en/account/settings");
    await expect(page.locator("#identity").getByText("Valid until 15 Jan 2026")).toBeVisible();
    await expect(page.getByLabel("Identity card")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Go to the company" })).toHaveCount(0);
  });
});
