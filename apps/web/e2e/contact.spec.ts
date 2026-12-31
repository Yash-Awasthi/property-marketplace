import { type Browser, expect, type Page, test } from "@playwright/test";
import { inspect } from "./inspect";
import { asksItself, stateOf, type Who } from "./people";

test.use(asksItself);

/** A small phone. */
const PHONE = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };

test.describe.configure({ mode: "serial" });

const open = async (browser: Browser, who: Who): Promise<Page> => {
  const context = await browser.newContext({
    ...PHONE,
    storageState: stateOf(who),
    baseURL: process.env.E2E_URL,
    timezoneId: "Asia/Kolkata",
  });
  return context.newPage();
};

const send = (page: Page, path: string, method: string, body?: object) =>
  page.evaluate(
    async (request) => {
      const reply = await fetch(request.path, {
        method: request.method,
        headers: {
          "idempotency-key": crypto.randomUUID(),
          ...(request.body && { "content-type": "application/json" }),
        },
        body: request.body && JSON.stringify(request.body),
      });
      return { status: reply.status, body: reply.status === 204 ? null : await reply.json() };
    },
    { path, method, body },
  );

/** The buyer and the broker have their own chat, so a block here touches no other test. */
let chatId = "";

test("the buyer starts a chat with the broker", async ({ browser }) => {
  const broker = await open(browser, "broker");
  await broker.goto("/en/account");
  const offers = await send(broker, "/v1/me/offers", "GET");
  const offer = offers.body.items.find((item: { status: string }) => item.status === "live");
  const buyer = await open(browser, "buyer");
  await buyer.goto("/en/account");
  const made = await send(buyer, `/v1/offers/${offer.id}/conversations`, "POST", {
    message: { id: crypto.randomUUID(), body: "Is this still available?" },
  });
  expect(made.status).toBe(201);
  chatId = made.body.id;
  await broker.context().close();
  await buyer.context().close();
});

test("200 chats are read page by page, filtered and searched", async ({ browser }) => {
  const page = await open(browser, "owner");
  await page.goto("/en/account");
  const me = (await send(page, "/v1/me", "GET")).body.id;
  const chat = (index: number) => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    buyerId: "someone",
    sellerId: me,
    buyerName: `Person ${index} with a rather long family name`,
    sellerName: "Owner",
    lastSequence: 1,
    buyerReadTo: 1,
    sellerReadTo: 0,
    intent: "sale",
    pricePaise: 415_000_000,
    typedAddress: "House 12, a very long lane name near the old water tank, Tatibandh, Raipur",
    lastMessageAt: new Date(Date.UTC(2026, 0, 1) - index * 60_000).toISOString(),
    closedAt: index % 7 ? null : "2026-01-01T00:00:00.000Z",
    last: { body: "x".repeat(120), senderId: "someone", sentAt: new Date().toISOString() },
  });
  const asked: URLSearchParams[] = [];
  await page.route(/\/v1\/conversations\?/, (route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(query);
    const from = Number(query.get("after") ?? 0);
    const count = query.get("q") ? 0 : 50;
    return route.fulfill({
      json: {
        items: Array.from({ length: count }, (_, at) => chat(from + at)),
        next: count && from + count < 200 ? String(from + count) : null,
      },
    });
  });

  expect(await inspect(page, "/en/account/messages")).toEqual([]);
  const names = page.getByRole("link", { name: /^Person / });
  await expect(names).toHaveCount(50);
  for (const count of [100, 150, 200]) {
    await page.getByRole("button", { name: "Show more chats" }).click();
    await expect(names).toHaveCount(count);
  }
  await expect(page.getByRole("button", { name: "Show more chats" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  await page.getByLabel("Which chats").selectOption("closed");
  await expect.poll(() => asked.at(-1)?.get("state")).toBe("closed");
  await page.getByLabel("Name of the other person").fill("nobody");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByText("No chat matches.")).toBeVisible();
  expect(asked.at(-1)?.get("q")).toBe("nobody");
  await page.context().close();
});

test("a message that could not be sent is kept and sent again", async ({ browser }) => {
  const page = await open(browser, "buyer");
  // Without the live connection every message goes as an ordinary request.
  await page.routeWebSocket(/\/v1\/live/, (socket) => socket.close());
  const messages = `**/v1/conversations/${chatId}/messages`;
  await page.route(messages, (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
  await page.goto(`/en/account/messages/${chatId}`);
  await expect(page.getByText(/A program checks messages before they are delivered/)).toBeVisible();

  await page.getByLabel("Message", { exact: true }).fill("Can I call on Sunday?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("list").getByText("Can I call on Sunday?")).toBeVisible();

  await page.unroute(messages);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expect(page.getByRole("list").getByText("Can I call on Sunday?")).toHaveCount(1);
  await page.context().close();
});

test("both sides say after a visit whether they met, and a disagreement is shown", async ({ browser }) => {
  // A visit cannot be made in the past, so the one that has started is put into the answers here.
  const visit = {
    id: "00000000-0000-4000-8000-0000000000aa",
    startsAt: new Date(Date.now() - 3_600_000).toISOString(),
    status: "confirmed",
    proposedBy: "someone",
    buyerSaid: null as string | null,
    sellerSaid: null as string | null,
  };
  const answerBy = () =>
    visit.buyerSaid || visit.sellerSaid ? new Date(Date.now() + 72 * 3_600_000).toISOString() : null;
  const join = async (who: "buyer" | "broker") => {
    const page = await open(browser, who);
    const side = who === "buyer" ? "buyerSaid" : "sellerSaid";
    await page.route(`**/v1/conversations/${chatId}`, async (route) => {
      const reply = await route.fetch();
      await route.fulfill({ response: reply, json: { ...(await reply.json()), visits: [visit] } });
    });
    await page.route("**/v1/me/visits", (route) =>
      route.fulfill({ json: { items: [{ ...visit, answerBy: answerBy() }] } }),
    );
    await page.route(`**/v1/visits/${visit.id}/*`, (route) => {
      visit[side] = route.request().url().endsWith("/complete") ? "yes" : "no";
      if (visit.buyerSaid && visit.sellerSaid && visit.buyerSaid !== visit.sellerSaid) visit.status = "disputed";
      return route.fulfill({ json: visit });
    });
    await page.goto(`/en/account/messages/${chatId}`);
    return page;
  };

  const buyer = await join("buyer");
  await expect(buyer.getByText(/Still to answer: you and/)).toBeVisible();
  await buyer.getByRole("button", { name: "We met" }).click();
  await expect(buyer.getByText(/You said: we met\. Still to answer: .*They can answer until/)).toBeVisible();
  await expect(buyer.getByRole("button", { name: "We met" })).toHaveCount(0);

  const broker = await join("broker");
  await expect(broker.getByText(/has answered\. Still to answer: you\. Answer until/)).toBeVisible();
  await broker.getByRole("button", { name: "We did not meet" }).click();
  await expect(broker.getByText(/You two gave different answers/)).toBeVisible();
  await expect(broker.getByRole("button", { name: "We met" })).toHaveCount(0);
  await buyer.context().close();
  await broker.context().close();
});

test("a file on its way says how much of it has gone", async ({ browser }) => {
  const page = await open(browser, "buyer");
  await page.goto(`/en/account/messages/${chatId}`);
  await page.locator("summary", { hasText: "Send a photo or paper" }).click();
  const session = await page.context().newCDPSession(page);
  await session.send("Network.enable");
  await session.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 20,
    downloadThroughput: -1,
    uploadThroughput: 200_000,
  });
  const buffer = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(600_000, 32)]);
  await page.getByLabel("Choose a file").setInputFiles({ name: "plan.pdf", mimeType: "application/pdf", buffer });
  const share = async () =>
    Number(await page.getByRole("progressbar").getAttribute("aria-valuenow", { timeout: 1000 }));
  await expect.poll(share, { intervals: [50] }).toBeGreaterThan(0);
  expect(await share()).toBeLessThan(100);
  await page.context().close();
});

test("a block is explained without saying who blocked", async ({ browser }) => {
  const buyer = await open(browser, "buyer");
  await buyer.goto(`/en/account/messages/${chatId}`);
  const broker = await open(browser, "broker");
  await broker.goto(`/en/account/messages/${chatId}`);
  await buyer.getByRole("button", { name: /^Block / }).click();
  await expect(buyer.getByText(/stopped between the two of you/)).toBeVisible();

  await broker.getByLabel("Message", { exact: true }).fill("Are you still there?");
  await broker.getByRole("button", { name: "Send", exact: true }).click();
  await expect(broker.getByText(/stopped between the two of you/)).toBeVisible();
  await expect(broker.getByRole("list").getByText("Are you still there?")).toBeVisible();
  await expect(broker.getByRole("button", { name: "Try again" })).toBeVisible();

  await buyer.getByRole("button", { name: /^Unblock / }).click();
  await expect(buyer.getByRole("button", { name: /^Block / })).toBeVisible();
  await broker.getByRole("button", { name: "Try again" }).click();
  await expect(broker.getByText(/stopped between the two of you/)).toHaveCount(0);
  await buyer.context().close();
  await broker.context().close();
});

test("a message with a number is not delivered, and its sender can edit it or ask for a look", async ({ browser }) => {
  const buyer = await open(browser, "buyer");
  await buyer.goto(`/en/account/messages/${chatId}`);
  const box = buyer.getByLabel("Message", { exact: true });
  const say = async (text: string) => {
    await box.fill(text);
    await buyer.getByRole("button", { name: "Send", exact: true }).click();
  };
  const number = `98765 ${String(Math.random()).slice(2, 7)}`;
  await say(`Call me on ${number}`);
  const kept = buyer.getByRole("region", { name: "Not delivered" });
  const item = kept.getByRole("listitem").filter({ hasText: number });
  await expect(item.getByText(/it holds a phone number/)).toBeVisible();
  await item.getByRole("button", { name: "Edit" }).click();
  await expect(box).toHaveValue(`Call me on ${number}`);
  await say(`Call me here at ${number.slice(-2)} past ten`);
  await expect(buyer.getByText(`Call me here at ${number.slice(-2)} past ten`)).toBeVisible();
  await item.getByRole("button", { name: "This is a mistake" }).click();
  await expect(item.getByText(/One of our staff looks at it/)).toBeVisible();

  const broker = await open(browser, "broker");
  await broker.goto(`/en/account/messages/${chatId}`);
  await expect(broker.getByText(`Call me here at ${number.slice(-2)} past ten`)).toBeVisible();
  await expect(broker.getByText(number)).toHaveCount(0);
  await broker.context().close();
  await buyer.context().close();
});
