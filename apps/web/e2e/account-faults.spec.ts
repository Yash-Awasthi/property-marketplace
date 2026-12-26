import { expect, type Page, test } from "@playwright/test";
import { stateOf } from "./people";

// The server is answered for here, so that a request can fail once and then work.

test.use({ storageState: stateOf("buyer") });

const AT = "2026-01-15T10:00:00.000Z";
const ID = "00000000-0000-4000-8000-000000000001";

const paths = (page: Page, replies: Record<string, unknown>) =>
  page.route(
    (url) => url.pathname.startsWith("/v1/") && url.pathname.slice(3) in replies,
    (route) => route.fulfill({ json: replies[new URL(route.request().url()).pathname.slice(3)] }),
  );

/** Fails until the returned function is called. */
async function broken(page: Page, path: string) {
  let down = true;
  await page.route(
    (url) => url.pathname === `/v1${path}`,
    (route) =>
      down ? route.fulfill({ status: 500, json: { code: "BROKEN", message: "It broke." } }) : route.fallback(),
  );
  return () => {
    down = false;
  };
}

const PAYMENTS = {
  "/features": { platformFee: true, advertising: false },
  "/plans": { free: true, items: [] },
  "/me/subscriptions": { items: [] },
  "/me/invoices": { items: [] },
  "/campaigns": { open: false, items: [] },
};
const CHAT = {
  id: ID,
  buyerId: ID,
  sellerId: ID,
  sellerName: "Ravi",
  buyerName: "Asha",
  propertyId: ID,
  typedAddress: "House 1",
  intent: "sale",
  pricePaise: 100_000_000,
  lastSequence: 0,
  sellerReadTo: 0,
  buyerReadTo: 0,
  visits: [],
};

const PAGES = [
  { path: "/payments", fails: "/me/invoices", replies: PAYMENTS, heading: "Plans and payments" },
  {
    path: "/messages",
    fails: "/me",
    replies: { "/conversations": { items: [CHAT], next: null } },
    heading: "Messages",
  },
  {
    path: `/messages/${ID}`,
    fails: "/me",
    replies: { [`/conversations/${ID}`]: CHAT, [`/conversations/${ID}/messages`]: { items: [] } },
    heading: "Asha",
  },
];
for (const { path, fails, replies, heading } of PAGES) {
  test(`"Try again" asks again for the part that failed, ${path}`, async ({ page }) => {
    await paths(page, replies);
    const mend = await broken(page, fails);
    await page.goto(`/en/account${path}`);
    const again = page.getByRole("button", { name: "Try again" });
    await expect(again).toBeVisible();
    mend();
    await again.click();
    await expect(again).toHaveCount(0);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
  });
}

test("a saved message is not called unsent when the list cannot be read after it", async ({ page }) => {
  // A live connection that never opens, so the message goes the ordinary way.
  await page.addInitScript(() => {
    class Never {
      static CONNECTING = 0;
      static OPEN = 1;
      readyState = 0;
      close() {}
    }
    window.WebSocket = Never as unknown as typeof WebSocket;
  });
  await paths(page, { [`/conversations/${ID}`]: CHAT });
  let saved: { id: string; body: string } | undefined;
  let reads = 0;
  await page.route(
    (url) => url.pathname === `/v1/conversations/${ID}/messages`,
    (route) => {
      if (route.request().method() === "POST") {
        saved = route.request().postDataJSON();
        return route.fulfill({ status: 201, json: {} });
      }
      if (!saved) return route.fulfill({ json: { items: [] } });
      if (++reads === 1) return route.fulfill({ status: 500, json: { code: "BROKEN", message: "It broke." } });
      const more = { sequence: 1, senderId: ID, senderName: "Ravi", kind: "text", details: {}, warning: null };
      const after = new URL(route.request().url()).searchParams.get("afterSequence");
      return route.fulfill({ json: { items: after === "0" ? [{ ...saved, ...more, sentAt: AT }] : [] } });
    },
  );
  await page.goto(`/en/account/messages/${ID}`);
  await page.getByLabel("Message", { exact: true }).fill("Still there?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => reads).toBeGreaterThan(0);
  await expect(page.getByText("It broke.")).toHaveCount(0);
  await expect(page.getByText("sending", { exact: true })).toHaveCount(0, { timeout: 14_000 });
  await expect(page.getByText("Still there?")).toBeVisible();
});

test("checking the record of the domain keeps what is typed in the form", async ({ page }) => {
  const record = { name: "_check.example.com", value: "abc" };
  await paths(page, {
    "/features": { partners: true },
    "/office": { office: {}, me: { role: "owner" } },
    "/office/keys": { items: [] },
    "/office/addresses": { items: [], failed: [] },
    "/office/sign-in": {
      redirectUrl: "https://example.com/back",
      signIn: { issuer: "", clientId: "", domain: "example.com", provedAt: null, record, startUrl: "" },
    },
    "/office/sign-in/proof": {},
  });
  await page.goto("/en/account/partners");
  await page.getByLabel("Client id").fill("typed");
  const checked = page.waitForResponse("**/v1/office/sign-in/proof");
  await page.getByRole("button", { name: "Check the record" }).click();
  await checked;
  await expect(page.getByRole("button", { name: "Check the record" })).toBeEnabled();
  await expect(page.getByLabel("Client id")).toHaveValue("typed");
});

test("experts of one state are not shown as those of another that did not load", async ({ page }) => {
  const lawyer = { id: ID, kind: "lawyer", name: "Lawyer One", licence: "L-1", paysUs: false, checkedAt: AT };
  await paths(page, { "/me/referrals": { items: [] } });
  await page.route(
    (url) => url.pathname === "/v1/professionals",
    (route) =>
      route.request().url().endsWith("state=CG")
        ? route.fulfill({ json: { items: [lawyer], states: ["CG", "MH"] } })
        : route.fulfill({ status: 500, json: { code: "BROKEN", message: "It broke." } }),
  );
  await page.goto("/en/account/experts");
  await expect(page.getByText("Lawyer One").first()).toBeVisible();
  await page.getByLabel("State", { exact: true }).selectOption("MH");
  await expect(page.getByText("It broke.")).toBeVisible();
  await expect(page.getByText("Lawyer One")).toHaveCount(0);
});

test("the last day of a plan reads right in Hindi", async ({ page }) => {
  const plan = { id: ID, termsCopy: { name: "Plus" }, startsAt: AT, endsAt: AT, cancelledAt: null, status: "paid" };
  await paths(page, { ...PAYMENTS, "/me/subscriptions": { items: [plan] } });
  await page.goto("/hi/account/payments");
  await expect(page.getByText(/2026 तक।/)).toBeVisible();
});

test("notices on this device can be switched on when the browser does not say how they stand", async ({ page }) => {
  await page.addInitScript(() => {
    ServiceWorkerContainer.prototype.getRegistration = () => Promise.reject(new DOMException("no", "SecurityError"));
    Object.defineProperty(Notification, "permission", { get: () => "default" });
  });
  await paths(page, { "/features": { pushKey: "key" } });
  await page.goto("/en/account/settings");
  await expect(page.getByRole("button", { name: "Allow notices in this browser" })).toBeVisible();
});
