import { type Browser, expect, type Page, test } from "@playwright/test";
import { noWorker, stateOf, type Who } from "./people";

test.use({
  ...noWorker,
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});
test.describe.configure({ mode: "serial" });

// Not the owner and the buyer: a call would ring in the pages the journey has open for them.
const SELLER: Who = "broker";
const BUYER: Who = "secondReviewer";

interface Held {
  tracks: MediaStreamTrack[];
  sockets: WebSocket[];
}

/** Keeps every microphone, camera and socket the page opens, so a test can look at them or cut them. */
const hold = () => {
  const held = window as unknown as Held;
  held.tracks = [];
  held.sockets = [];
  const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (wanted) => {
    const stream = await get(wanted);
    held.tracks.push(...stream.getTracks());
    return stream;
  };
  window.WebSocket = class extends WebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      held.sockets.push(this);
    }
  };
};

const open = async (browser: Browser, who: Who, path: string): Promise<Page> => {
  const context = await browser.newContext({
    storageState: stateOf(who),
    baseURL: process.env.E2E_URL,
    timezoneId: "Asia/Kolkata",
  });
  await context.addInitScript(hold);
  const page = await context.newPage();
  await page.goto(path);
  return page;
};

const ask = (page: Page, method: string, path: string, body?: object) =>
  page.evaluate(
    async ([method, path, body]) => {
      const reply = await fetch(`/v1${path}`, {
        method: method as string,
        headers: {
          "idempotency-key": crypto.randomUUID(),
          ...(body ? { "content-type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!reply.ok) throw new Error(`${method} ${path}: ${reply.status} ${await reply.text()}`);
      return reply.status === 204 ? null : reply.json();
    },
    [method, path, body] as const,
  );

let chatPath = "";
let propertyPath = "";

test.beforeAll(async ({ browser }) => {
  const seller = await open(browser, SELLER, "/en/account");
  const buyer = await open(browser, BUYER, "/en/account");
  const { items } = await ask(seller, "GET", "/me/offers");
  const offer = items.find((item: { status: string }) => item.status === "live");
  propertyPath = `/en/property/${offer.propertyId}`;
  const message = { id: crypto.randomUUID(), body: "Is this still available?" };
  const { id } = await ask(buyer, "POST", `/offers/${offer.id}/conversations`, { message });
  chatPath = `/en/account/messages/${id}`;
  // Both agree, so quiet hours do not stop a run at night.
  for (const page of [seller, buyer]) await ask(page, "PUT", `/conversations/${id}/call-permission`, { allow: true });
  await seller.context().close();
  await buyer.context().close();
});

const onCall = (page: Page) => page.getByText(/On a call with/);
const live = (page: Page) =>
  page.evaluate(() => (window as unknown as Held).tracks.filter((track) => track.readyState === "live").length);

async function connected(page: Page) {
  await expect(onCall(page)).toBeVisible();
  const picture = page.locator("video").first();
  await expect.poll(() => picture.evaluate((node: HTMLVideoElement) => node.videoWidth)).toBeGreaterThan(0);
  await expect(page.getByText(/Connecting|Reconnecting|No sound found/)).toHaveCount(0);
}

async function callAndAnswer(buyer: Page, seller: Page) {
  await buyer.getByRole("button", { name: "Video call" }).click();
  await seller.getByRole("button", { name: "Answer" }).click();
  for (const page of [buyer, seller]) await connected(page);
}

const both = async (browser: Browser, sellerPath: string) => ({
  buyer: await open(browser, BUYER, chatPath),
  seller: await open(browser, SELLER, sellerPath),
});
const close = async (...pages: Page[]) => {
  for (const page of pages) await page.context().close();
};

test("a call rings while the other reads a property, and End turns the microphone off at once", async ({ browser }) => {
  const { buyer, seller } = await both(browser, propertyPath);
  await buyer.getByRole("button", { name: "Video call" }).click();
  const ringing = seller.getByRole("region", { name: "Call" });
  await expect(ringing).toContainText("is calling");
  await expect(ringing.getByRole("link", { name: "Chat" })).toHaveAttribute("href", chatPath);
  await expect(ringing.locator("a[href*='/property/']")).toBeVisible();
  await seller.getByRole("button", { name: "Answer" }).click();
  for (const page of [buyer, seller]) await connected(page);

  // The server is slow to answer. The microphone must not wait for it.
  await buyer.route("**/v1/calls/*/end", async (route) => {
    await new Promise((done) => setTimeout(done, 3000));
    await route.continue();
  });
  await buyer.getByRole("button", { name: "End the call" }).click();
  await expect.poll(() => live(buyer), { timeout: 1000 }).toBe(0);
  await expect(onCall(seller)).toHaveCount(0);
  await expect.poll(() => live(seller), { timeout: 1000 }).toBe(0);
  await close(buyer, seller);
});

test("a declined call says so to the caller", async ({ browser }) => {
  const { buyer, seller } = await both(browser, "/en/account/saved");
  await buyer.getByRole("button", { name: "Call", exact: true }).click();
  await seller.getByRole("button", { name: "Decline" }).click();
  await expect(buyer.getByText("They could not take the call.")).toBeVisible();
  await expect.poll(() => live(buyer)).toBe(0);
  await close(buyer, seller);
});

test("closing the tab ends the call for the other person", async ({ browser }) => {
  const { buyer, seller } = await both(browser, "/en/account/messages");
  await callAndAnswer(buyer, seller);
  await buyer.close({ runBeforeUnload: true });
  // Far sooner than the 45 seconds after which the server gives up on a silent call.
  await expect(onCall(seller)).toHaveCount(0, { timeout: 10_000 });
  await expect.poll(() => live(seller)).toBe(0);
  await close(buyer, seller);
});

const cut = async (page: Page) => {
  await page.context().setOffline(true);
  await page.evaluate(() => {
    for (const socket of (window as unknown as Held).sockets) socket.close();
  });
};

test("a call goes on after the network is lost for ten seconds", async ({ browser }) => {
  const { buyer, seller } = await both(browser, chatPath);
  await callAndAnswer(buyer, seller);
  await cut(buyer);
  await buyer.waitForTimeout(10_000);
  await buyer.context().setOffline(false);
  await connected(buyer);
  await connected(seller);
  // The live connection is back: the end still arrives.
  await seller.getByRole("button", { name: "End the call" }).click();
  await expect(onCall(buyer)).toHaveCount(0);
  await close(buyer, seller);
});

test("an answer given while the caller is offline still connects", async ({ browser }) => {
  const { buyer, seller } = await both(browser, chatPath);
  await buyer.getByRole("button", { name: "Video call" }).click();
  await expect(seller.getByRole("button", { name: "Answer" })).toBeVisible();
  await cut(buyer);
  await seller.getByRole("button", { name: "Answer" }).click();
  await buyer.waitForTimeout(3000);
  await buyer.context().setOffline(false);
  for (const page of [buyer, seller]) await connected(page);
  await buyer.getByRole("button", { name: "End the call" }).click();
  await expect(onCall(seller)).toHaveCount(0);
  await close(buyer, seller);
});

/** The server gives back a call that is open already, as it does for the video check of land. */
async function giveBack(page: Page, outcome: string) {
  const call = { id: crypto.randomUUID(), medium: "browser_video", startedBy: crypto.randomUUID() };
  await page.route("**/v1/conversations/*/calls", (route) => route.fulfill({ status: 201, json: call }));
  await page.route(`**/v1/calls/${call.id}`, (route) => route.fulfill({ json: { outcome, ended: false } }));
  const said: string[] = [];
  await page.route(`**/v1/calls/${call.id}/*`, (route) => {
    said.push(new URL(route.request().url()).pathname.split("/").at(-1)!);
    return route.fulfill({ json: { id: call.id, outcome: "answered" } });
  });
  // The server does not know this call and would say so.
  await page.evaluate(() => {
    // Also for a connection that opens later.
    WebSocket.prototype.send = () => {};
    Object.getPrototypeOf(WebSocket).prototype.send = () => {};
  });
  return said;
}

test("starting a call that the other side already rings answers it", async ({ browser }) => {
  const buyer = await open(browser, BUYER, chatPath);
  const said = await giveBack(buyer, "ringing");
  await buyer.getByRole("button", { name: "Video call" }).click();
  await expect(onCall(buyer)).toBeVisible();
  expect(said).toEqual(["answer"]);
  await close(buyer);
});

test("a call that runs on another device is neither shown as new nor ended here", async ({ browser }) => {
  const buyer = await open(browser, BUYER, chatPath);
  const said = await giveBack(buyer, "answered");
  await buyer.getByRole("button", { name: "Video call" }).click();
  await expect(buyer.getByText(/already open on another page or device/).first()).toBeVisible();
  await expect(buyer.getByRole("button", { name: "End the call" })).toHaveCount(0);
  await expect.poll(() => live(buyer)).toBe(0);
  expect(said).toEqual([]);
  await close(buyer);
});

test("a recording can still be saved while the next call rings", async ({ browser }) => {
  const { buyer, seller } = await both(browser, chatPath);
  await callAndAnswer(buyer, seller);
  for (const page of [buyer, seller]) await page.getByRole("button", { name: "I agree to record" }).click();
  await expect(seller.getByText("Recording.")).toBeVisible();
  await seller.waitForTimeout(1500);
  await buyer.getByRole("button", { name: "End the call" }).click();
  const saved = seller.getByRole("link", { name: "Save the recording on this device" });
  await expect(saved).toBeVisible();
  await buyer.getByRole("button", { name: "Video call" }).click();
  await expect(seller.getByRole("button", { name: "Decline" })).toBeVisible();
  await expect(saved).toBeVisible();
  await seller.getByRole("button", { name: "Decline" }).click();
  await seller.getByRole("button", { name: "Close" }).click();
  await expect(saved).toHaveCount(0);
  await close(buyer, seller);
});

test("an answer about recording that comes after the call does not reach the next call", async ({ browser }) => {
  const { buyer, seller } = await both(browser, chatPath);
  await callAndAnswer(buyer, seller);
  await seller.getByRole("button", { name: "I agree to record" }).click();
  await expect(seller.getByRole("button", { name: "Stop agreeing to recording" })).toBeVisible();
  let release = () => {};
  const ended = new Promise<void>((done) => {
    release = done;
  });
  await buyer.route("**/v1/calls/*/recording-consent", async (route) => {
    const response = await route.fetch();
    await ended;
    await route.fulfill({ response });
  });
  await buyer.getByRole("button", { name: "I agree to record" }).click();
  await expect(seller.getByText("Recording.")).toBeVisible();
  await buyer.getByRole("button", { name: "End the call" }).click();
  await expect(onCall(seller)).toHaveCount(0);
  const late = buyer.waitForResponse("**/recording-consent");
  release();
  await late;
  await callAndAnswer(buyer, seller);
  await expect(buyer.getByRole("button", { name: "I agree to record" })).toBeVisible();
  await expect(buyer.getByText("Recording.")).toHaveCount(0);
  await buyer.getByRole("button", { name: "End the call" }).click();
  await close(buyer, seller);
});

test("the note about a weak connection goes with the call", async ({ browser }) => {
  const { buyer, seller } = await both(browser, chatPath);
  await callAndAnswer(buyer, seller);
  await buyer.evaluate(() => {
    const report = new Map([["one", { type: "remote-inbound-rtp", fractionLost: 0.5 }]]);
    RTCPeerConnection.prototype.getStats = async () => report as unknown as RTCStatsReport;
  });
  const note = buyer.getByText("The connection is weak, so your picture is off.");
  await expect(note).toBeVisible({ timeout: 20_000 });
  await buyer.getByRole("button", { name: "End the call" }).click();
  await expect(onCall(buyer)).toHaveCount(0);
  await expect(note).toHaveCount(0);
  await close(buyer, seller);
});
