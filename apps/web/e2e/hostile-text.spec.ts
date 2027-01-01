import { randomUUID } from "node:crypto";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { PEOPLE, signInState } from "./people";
import { query, runStack } from "./stack";

// Every name, address and text of the market is hostile here, so this runs on a database of its own.
test.describe.configure({ mode: "default" });

/** Ends an attribute, a script and an element, whichever it stands in, and then marks the page. */
const HOSTILE = `"'></script><b data-hostile>x</b><img data-hostile src=x onerror=window.hit=1>`;

let stop: () => Promise<void>;
let shared: (string | undefined)[];

test.beforeAll(async () => {
  test.setTimeout(180_000);
  shared = [process.env.E2E_URL, process.env.E2E_DATABASE];
  stop = await runStack({}, "test-results/stack-hostile.log");
});
test.afterAll(async () => {
  // Other files of this worker go on with the shared stack.
  [process.env.E2E_URL, process.env.E2E_DATABASE] = shared;
  await stop?.();
});

/** Opens a page as a reader does and says what is wrong with it. */
async function opened(page: Page, path: string, shown: boolean): Promise<string[]> {
  const answer = await page.goto(path, { waitUntil: "networkidle" });
  const { marked, hit, says } = await page.evaluate(() => ({
    marked: document.querySelectorAll("[data-hostile]").length,
    hit: (window as { hit?: number }).hit ?? 0,
    // biome-ignore lint/performance/useDomNodeTextContent: only what a reader sees counts, not the text of scripts
    says: document.body.innerText.includes("<b data-hostile>"),
  }));
  return [
    ...(answer!.status() < 400 ? [] : [`${path}: ${answer!.status()}`]),
    ...(marked ? [`${path}: the text became ${marked} elements`] : []),
    ...(hit ? [`${path}: the text ran as a script`] : []),
    // Without this the page could be empty, and then it proves nothing.
    ...(shown && !says ? [`${path}: the text is not shown`] : []),
  ];
}

const as = async (browser: Browser, number: string) =>
  (
    await browser.newContext({ storageState: await signInState(browser, number), baseURL: process.env.E2E_URL })
  ).newPage();

test("text that people save is shown as text on every page, whoever opens it", async ({ browser }) => {
  test.setTimeout(240_000);
  // The people sign in first, because the pages find them by what they are called.
  const buyer = await as(browser, PEOPLE.buyer);
  const owner = await as(browser, PEOPLE.owner);
  const reviewer = await as(browser, PEOPLE.reviewer);
  const { items } = await (await buyer.request.get("/v1/search?intent=sale")).json();
  const property = await (await buyer.request.get(`/v1/properties/${items[0].id}`)).json();
  const [{ sellerId, offerId }] = property.sellers;
  const send = (page: Page, path: string, data: object) =>
    page.request.post(`/v1${path}`, {
      headers: { origin: process.env.E2E_URL!, "idempotency-key": randomUUID() },
      data,
    });

  await query("update account set display_name = $1", [HOSTILE.slice(0, 80)]);
  await query(
    "update property set typed_address = $1, project_name = case when project_name is null then null else $1 end",
    [HOSTILE],
  );
  await query("update offer set description = $1", [HOSTILE]);
  const chat = await send(buyer, `/offers/${offerId}/conversations`, { message: { id: randomUUID(), body: HOSTILE } });
  expect(chat.status(), await chat.text()).toBe(201);
  const { id: chatId } = await chat.json();
  const care = { kind: "write", topic: "other", subject: HOSTILE, body: HOSTILE };
  expect((await send(buyer, "/me/care", care)).status()).toBe(201);
  const complaint = await send(buyer, "/complaints", {
    category: "fake_listing",
    subjectType: "offer",
    subjectId: offerId,
    description: HOSTILE,
  });
  expect(complaint.status()).toBe(201);

  const wrong: string[] = [];
  const visitor = await (await browser.newContext({ baseURL: process.env.E2E_URL })).newPage();
  for (const lang of ["en", "hi"]) {
    wrong.push(
      ...(await opened(visitor, `/${lang}/property/${property.id}`, true)),
      ...(await opened(visitor, `/${lang}/seller/${sellerId}`, true)),
      ...(await opened(visitor, `/${lang}`, false)),
      ...(await opened(visitor, `/${lang}/search?intent=sale`, false)),
      ...(await opened(visitor, `/${lang}/search?q=${encodeURIComponent(HOSTILE)}`, false)),
      ...(await opened(visitor, `/${lang}/locality/${property.localityId}`, false)),
      ...(await opened(visitor, `/${lang}/projects`, false)),
      ...(await opened(buyer, `/${lang}/account/messages/${chatId}`, true)),
      ...(await opened(buyer, `/${lang}/account/care`, true)),
      ...(await opened(owner, `/${lang}/account/offers`, false)),
    );
  }
  wrong.push(
    ...(await opened(reviewer, "/en/staff/complaints", true)),
    ...(await opened(reviewer, "/en/staff/care", true)),
    ...(await opened(reviewer, `/en/staff/property/${property.id}`, true)),
  );
  expect(wrong).toEqual([]);
});
