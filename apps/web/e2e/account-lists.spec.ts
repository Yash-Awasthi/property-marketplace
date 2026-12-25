import { expect, type Page, test } from "@playwright/test";
import { stateOf } from "./people";

// The lists are answered here, so that each can be seen empty and full.

const LANGUAGES = ["en", "hi"] as const;
type Lang = (typeof LANGUAGES)[number];
const AT = "2026-01-15T10:00:00.000Z";
const many = <T>(make: (n: number) => T, count = 25): T[] => Array.from({ length: count }, (_, i) => make(i + 1));
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

async function answer(page: Page, replies: Record<string, unknown>) {
  await page.route(
    (url) => url.pathname.slice(3) in replies && url.pathname.startsWith("/v1/"),
    (route) => route.fulfill({ json: replies[new URL(route.request().url()).pathname.slice(3)] }),
  );
}

const notice = (n: number) => ({
  id: id(n),
  template: "offer_live",
  text: `Notice ${n}`,
  topic: "offers",
  data: {},
  createdAt: AT,
  readAt: null,
});
const offer = (n: number) => ({
  id: id(n),
  propertyId: id(n),
  intent: "sale",
  status: "live",
  pricePaise: 100_000_000,
  closedReason: null,
  availabilityConfirmedAt: AT,
  type: "home",
  typedAddress: `House ${n}`,
  areaSqft: 900,
  nameEn: "Shankar Nagar",
  nameHi: null,
  checksLeft: 0,
});
const request = (n: number) => ({
  id: id(n),
  result: "pending",
  grantedBy: null,
  revokedAt: null,
  createdAt: AT,
  offerId: id(n),
  propertyId: id(n),
  intent: "sale",
  pricePaise: null,
  typedAddress: `House ${n}`,
  broker: `Broker ${n}`,
  endsAt: null,
  title: null,
});
const report = (n: number) => ({ number: n, category: "wrong_details", resolveBy: AT, outcome: null });
const expert = (n: number) => ({
  id: id(n),
  kind: "lawyer",
  name: `Lawyer ${n}`,
  licence: "L-1",
  paysUs: false,
  checkedAt: AT,
});
const referral = (n: number) => ({
  id: id(n),
  name: `Asked ${n}`,
  status: "accepted",
  createdAt: AT,
  answerEndsAt: AT,
});
const search = (n: number) => ({ id: id(n), name: `Search ${n}`, filters: {}, frequency: "off" });
const home = (n: number) => ({
  id: id(n),
  type: "home",
  typedAddress: `Saved house ${n}`,
  latitude: 21.25,
  longitude: 81.63,
  areaSqft: 900,
  bedrooms: 2,
  nameEn: "Shankar Nagar",
  nameHi: null,
  saleLow: null,
  saleHigh: null,
  rentLow: null,
  rentHigh: null,
  sellers: 0,
  confirmed: null,
  frozen: false,
  photo: null,
  page: "closed",
  details: {},
});
const invoice = (n: number) => ({
  id: id(n),
  amountPaise: 10_000,
  status: "paid",
  invoiceNumber: `INV-${n}`,
  createdAt: AT,
  refunds: [],
});

interface List {
  path: string;
  replies: (count: number) => Record<string, unknown>;
  empty: Record<Lang, string>;
  rows: (page: Page) => ReturnType<Page["locator"]>;
}

const rowsWith = (text: RegExp) => (page: Page) => page.locator("li").filter({ hasText: text });
const LISTS: List[] = [
  {
    path: "/requests",
    replies: (count) => ({
      "/me/consent-requests": { items: many(request, count) },
      "/me/sale-reports": { items: [] },
    }),
    empty: { en: "No requests.", hi: "कोई अनुरोध नहीं।" },
    rows: rowsWith(/Broker \d/),
  },
  {
    path: "/reports",
    replies: (count) => ({ "/me/complaints": { items: many(report, count) } }),
    empty: { en: "You have not reported anything.", hi: "आपने कोई शिकायत नहीं की।" },
    rows: (page) => page.locator('li a[href*="/account/reports/"]'),
  },
  {
    path: "/experts",
    replies: (count) => ({
      "/professionals": { items: many(expert, count), states: count ? ["CG"] : [] },
      "/me/referrals": { items: [] },
    }),
    empty: { en: "Nobody is listed yet.", hi: "अभी सूची में कोई नहीं है।" },
    rows: rowsWith(/Lawyer \d/),
  },
  {
    path: "/experts",
    replies: (count) => ({
      "/professionals": { items: [], states: [] },
      "/me/referrals": { items: many(referral, count) },
    }),
    empty: { en: "You have not asked anyone yet.", hi: "आपने अभी किसी से नहीं पूछा।" },
    rows: rowsWith(/Asked \d/),
  },
  {
    path: "/saved",
    replies: (count) => ({
      "/me/searches": { items: many(search, count) },
      "/me/saved": { items: [] },
      "/me/consents": { items: [] },
    }),
    empty: { en: "Save a search to hear", hi: "नई संपत्तियों की खबर" },
    rows: rowsWith(/Search \d/),
  },
  {
    path: "/saved",
    replies: (count) => ({
      "/me/searches": { items: [] },
      "/me/saved": { items: many(home, count) },
      "/me/consents": { items: [] },
    }),
    empty: { en: "Press “Save” on a property", hi: "किसी संपत्ति को यहाँ रखने" },
    rows: (page) => page.locator("article"),
  },
  {
    path: "/payments",
    replies: (count) => ({
      "/features": { platformFee: true, advertising: false },
      "/plans": { free: false, items: [] },
      "/me/subscriptions": { items: [] },
      "/me/invoices": { items: many(invoice, count) },
      "/campaigns": { open: false, items: [] },
    }),
    empty: { en: "No payments.", hi: "कोई भुगतान नहीं।" },
    rows: rowsWith(/INV-\d/),
  },
];

test.use({ storageState: stateOf("buyer") });

for (const lang of LANGUAGES) {
  const more = lang === "en" ? "Show more" : "और दिखाएँ";

  for (const [index, list] of LISTS.entries()) {
    test(`an empty and a full list ${index} at /account${list.path}, ${lang}`, async ({ page }) => {
      await answer(page, list.replies(0));
      await page.goto(`/${lang}/account${list.path}`);
      await expect(page.getByText(list.empty[lang])).toBeVisible();
      await page.unrouteAll();
      await answer(page, list.replies(25));
      await page.reload();
      await expect(list.rows(page)).toHaveCount(20);
      await page.getByRole("button", { name: more }).click();
      await expect(list.rows(page)).toHaveCount(25);
      await expect(page.getByRole("button", { name: more })).toHaveCount(0);
    });
  }

  test(`notices: empty, and pages from the server, ${lang}`, async ({ page }) => {
    let full = false;
    await page.route(
      (url) => url.pathname === "/v1/me/notifications",
      (route) => {
        const after = new URL(route.request().url()).searchParams.get("after");
        if (!full) return route.fulfill({ json: { items: [], next: null, unread: 0 } });
        const items = after ? [21, 22, 23, 24, 25].map(notice) : many(notice, 20);
        return route.fulfill({ json: { items, next: after ? null : "more", unread: 25 } });
      },
    );
    await page.goto(`/${lang}/account`);
    await expect(page.getByText(lang === "en" ? "Nothing yet." : "अभी कुछ नहीं।")).toBeVisible();
    full = true;
    await page.reload();
    await expect(rowsWith(/Notice \d/)(page)).toHaveCount(20);
    await page.getByRole("button", { name: more }).click();
    await expect(rowsWith(/Notice \d/)(page)).toHaveCount(25);
    await expect(page.getByRole("button", { name: more })).toHaveCount(0);
  });
  test(`offers: empty, and pages from the server, ${lang}`, async ({ page }) => {
    let full = false;
    await page.route(
      (url) => url.pathname === "/v1/me/offers",
      (route) => {
        const after = new URL(route.request().url()).searchParams.get("after");
        if (!full) return route.fulfill({ json: { items: [], next: null } });
        const items = after ? [offer(21)] : many(offer, 20);
        return route.fulfill({ json: { items, next: after ? null : "more" } });
      },
    );
    await page.goto(`/${lang}/account/offers`);
    await expect(
      page.getByText(lang === "en" ? "You have not listed anything." : "आपने अभी कुछ नहीं डाला।"),
    ).toBeVisible();
    full = true;
    await page.reload();
    await expect(rowsWith(/House \d/)(page)).toHaveCount(20);
    await page.getByRole("button", { name: more }).click();
    await expect(rowsWith(/House \d/)(page)).toHaveCount(21);
  });
}

test("an offer is confirmed as available with one press", async ({ page }) => {
  await answer(page, {
    "/me/offers": { items: [offer(1)], next: null },
    [`/offers/${id(1)}/confirm-availability`]: {
      status: "live",
      closedReason: null,
      availabilityConfirmedAt: new Date().toISOString(),
    },
  });
  await page.goto("/en/account/offers");
  const button = page.getByRole("button", { name: "Still available" });
  await button.click();
  await expect(button).toHaveCount(0);
});

test("one notice is marked when opened, and all with the button", async ({ page }) => {
  const marked: string[] = [];
  await answer(page, { "/me/notifications": { items: [notice(1), notice(2)], unread: 2 } });
  await page.route("**/v1/me/notifications/**", (route) => {
    marked.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 204 });
  });
  await page.goto("/en/account");
  await expect(page.getByRole("button", { name: "Mark all as read" })).toBeVisible();
  expect(marked).toEqual([]);
  await page.getByRole("link", { name: "Notice 1" }).click();
  await expect(page).toHaveURL(/\/en\/account\/offers$/);
  expect(marked).toEqual([`/v1/me/notifications/${id(1)}/read`]);
  await page.goto("/en/account");
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect.poll(() => marked.at(-1)).toBe("/v1/me/notifications/read");
});

test("the owner answers whether a property is sold", async ({ page }) => {
  const question = {
    id: id(1),
    reason: "sold",
    answerBy: AT,
    sellerName: "Ravi",
    type: "home",
    nameEn: "Shankar Nagar",
    nameHi: null,
  };
  await answer(page, { "/me/consent-requests": { items: [] }, "/me/sale-reports": { items: [question] } });
  let sent: unknown;
  await page.route(`**/v1/me/sale-reports/${id(1)}`, (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ json: { closed: [] } });
  });
  await page.goto("/en/account/requests");
  await page.getByRole("button", { name: "No, that is wrong" }).click();
  await expect(page.getByText("Our staff will look into it.")).toBeVisible();
  expect(sent).toEqual({ answer: "no" });
});

test("a report shows who has it and takes more words", async ({ page }) => {
  const one = {
    ...report(7),
    description: "The price is wrong.",
    createdAt: AT,
    acknowledgeBy: AT,
    acknowledgedAt: null,
    resolvedAt: null,
    replies: [],
    appeal: null,
    canAppeal: false,
    canAdd: true,
    desk: "complaints",
    officer: "A. Officer",
    files: [],
  };
  await answer(page, { "/complaints/7": one });
  let sent: unknown;
  await page.route("**/v1/complaints/7/additions", (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { number: 7 } });
  });
  await page.goto("/en/account/reports/7");
  await expect(page.getByText("A. Officer")).toBeVisible();
  await expect(page.getByText("Decision by")).toBeVisible();
  await expect(page.getByLabel("Add a file")).toBeVisible();
  await page.getByLabel("Add something").fill("It is still wrong.");
  await page.getByRole("button", { name: "Add to the report", exact: true }).click();
  await expect(page.getByText("Added to your report.")).toBeVisible();
  expect(sent).toEqual({ body: "It is still wrong." });
});

for (const lang of LANGUAGES) {
  test(`a partner answers a request from the link, ${lang}`, async ({ page }) => {
    const asked = {
      kind: "lawyer",
      status: "requested",
      facts: { name: "Asha", language: "en" },
      answerEndsAt: AT,
      buyer: null,
    };
    let token: unknown;
    await page.route("**/v1/referrals/link", (route) => {
      token = route.request().postDataJSON();
      return route.fulfill({ json: asked });
    });
    await page.route("**/v1/referrals/answer", (route) =>
      route.fulfill({ json: { ...asked, status: "accepted", buyer: { phone: "+919222222222", email: null } } }),
    );
    await page.goto(`/${lang}/expert-request#secret`);
    await page.getByRole("button", { name: lang === "en" ? "Accept" : "स्वीकार करें" }).click();
    await expect(page.getByRole("link", { name: "+919222222222" })).toBeVisible();
    expect(token).toEqual({ token: "secret" });
  });
}

test("a link without its token says that it does not work", async ({ page }) => {
  await page.goto("/en/expert-request");
  await expect(page.getByRole("heading", { name: "This link does not work" })).toBeVisible();
});
