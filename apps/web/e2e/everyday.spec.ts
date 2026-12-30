import { type Browser, expect, type Page, type Route, test } from "@playwright/test";
import { codeIn, digits, stateOf, type Who } from "./people";

/** What a person has chosen or typed stays as they meant it. Rare states are given by the test, not made. */

const ID = "00000000-0000-7000-8000-00000000000";

const open = async (browser: Browser, who?: Who, timezoneId = "Asia/Kolkata"): Promise<Page> => {
  const context = await browser.newContext({
    ...(who && { storageState: stateOf(who) }),
    baseURL: process.env.E2E_URL,
    timezoneId,
  });
  return context.newPage();
};

/** Answers one address itself. `sent` holds what the page sent to it. */
async function answer(page: Page, path: string | RegExp, reply: unknown, method = "GET") {
  const sent: Record<string, unknown>[] = [];
  await page.route(path, async (route: Route) => {
    if (route.request().method() !== method) return route.fallback();
    if (method !== "GET") sent.push(route.request().postDataJSON() ?? {});
    await route.fulfill({ json: typeof reply === "function" ? reply(route) : reply });
  });
  return sent;
}

const publicIds = async (page: Page): Promise<string[]> => {
  const { items } = await (await page.request.get("/v1/search?intent=sale")).json();
  return items.filter((item: { frozen: boolean }) => !item.frozen).map((item: { id: string }) => item.id);
};

test("a second device adds to the comparison of the account", async ({ browser }) => {
  const first = await open(browser, "buyer");
  const [a, b, c] = await publicIds(first);
  for (const [at, id] of [a, b].entries()) {
    await first.goto(`/en/property/${id}`);
    await first.getByRole("button", { name: "Compare", exact: true }).click();
    await expect(first.getByRole("button", { name: "Remove from comparison" })).toBeVisible();
    if (at) await expect(first.getByRole("link", { name: "Compare 2 properties" })).toBeVisible();
  }
  const second = await open(browser, "buyer");
  await second.goto(`/en/property/${c}`);
  await expect(second.getByRole("link", { name: "Compare 2 properties" })).toBeVisible();
  await second.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(second.getByRole("link", { name: "Compare 3 properties" })).toBeVisible();
  for (const id of [a, b, c]) {
    await second.goto(`/en/property/${id}`);
    await second.getByRole("button", { name: "Remove from comparison" }).click();
    await expect(second.getByRole("button", { name: "Compare", exact: true })).toBeVisible();
  }
  for (const page of [first, second]) await page.context().close();
});

test("a language changed on the sign-in page is the one the person goes on in", async ({ browser }) => {
  const page = await open(browser);
  const phone = `7${digits(9)}`;
  await page.goto(`/en/sign-in?next=${encodeURIComponent("/en/projects?page=1")}`);
  await page.getByRole("link", { name: "हिन्दी" }).or(page.locator('a[hreflang="hi"]')).first().click();
  await page.waitForURL(/\/hi\/sign-in/);
  await page.getByLabel(/मोबाइल/).fill(phone);
  await page.getByRole("button", { name: "कोड भेजें" }).click();
  await expect(page.getByLabel("6 अंकों का कोड")).toBeVisible();
  await page.getByLabel("6 अंकों का कोड").fill(await codeIn(page, phone));
  await page.getByRole("button", { name: "आगे बढ़ें" }).click();
  await page.getByLabel("आपका नाम").fill(`Reader ${digits(6)}`);
  await page.getByLabel("मेरी उम्र 18 साल या अधिक है।").check();
  await page.getByRole("button", { name: "मेरा खाता बनाएँ" }).click();
  await page.waitForURL((url) => url.pathname === "/hi/projects" && url.search === "?page=1");
  await page.context().close();
});

test("the list of places stays closed after one is taken", async ({ browser }) => {
  const page = await open(browser);
  const [id] = await publicIds(page);
  await page.goto(`/en/property/${id}`);
  await page.getByText("Distance to your office, school or home").click();
  const place = page.getByRole("combobox", { name: /locality or village|मोहल्ला/i });
  await place.pressSequentially("tatiband");
  await page.getByRole("option", { name: /Tatibandh/ }).click();
  await expect(page.locator("summary", { hasText: "Tatibandh" })).toContainText("in a straight line");
  // Longer than it waits before it asks for places.
  await page.waitForTimeout(700);
  await expect(page.getByRole("option")).toHaveCount(0);
  expect(await place.evaluate((field: HTMLInputElement) => field.validity.valid)).toBe(true);
  await place.fill("tatib");
  await expect(page.getByRole("option").first()).toBeVisible();
  await expect(place).toHaveValue("tatib");
  await page.context().close();
});

test("a pin typed while the map loads is where the map opens, and a plot has no bedrooms", async ({ browser }) => {
  const page = await open(browser, "owner");
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route("**/v1/map-loads", async (route) => {
    await held;
    await route.fulfill({ json: { open: true } });
  });
  const sent = await answer(page, "**/v1/properties/match", { result: "possible", candidates: [] }, "POST");
  const next = page.getByRole("button", { name: "Continue" });
  await page.goto("/en/list");
  for (const choice of ["Sale", "Flat", "Owner"]) await page.locator("main").getByText(choice, { exact: true }).click();
  await next.click();
  await page.getByRole("combobox", { name: /locality or village|मोहल्ला/i }).fill("tatiband");
  await page.getByRole("option", { name: /Tatibandh/ }).click();
  await page.getByLabel("Full address").fill("Test flat, Canal road, Tatibandh, Raipur");
  await page.getByLabel("PIN code").fill("492099");
  await page.getByLabel("Latitude").fill("21.26");
  await page.getByLabel("Longitude").fill("81.58");
  release();
  if (!process.env.MAP_KEY) {
    await expect(page.locator("[data-map=stand-in]")).toHaveAttribute("data-center", "81.58000,21.26000");
  }
  await page.getByRole("button", { name: "The pin is on the property" }).click();
  await next.click();
  await page.getByLabel("Bedrooms").fill("2");

  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Back" }).click();
  await page.locator("main").getByText("Plot", { exact: true }).click();
  await next.click();
  await next.click();
  await expect(page.getByLabel("Bedrooms")).toHaveCount(0);
  await page.getByLabel("Khasra or survey number").fill("12/3");
  await page.getByLabel("Area", { exact: true }).fill("1200");
  await page.getByLabel(/^Yes, show the exact place/).check();
  await next.click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ type: "plot" });
  expect(sent[0]).not.toHaveProperty("bedrooms");
  await page.context().close();
});

test("a time is typed in India time on a device of another zone", async ({ browser }) => {
  const page = await open(browser, "admin", "Asia/Dubai");
  const sent = await answer(page, "**/v1/staff/orders", { id: `${ID}1`, number: 1 }, "POST");
  await page.goto("/en/staff/orders");
  const field = page.getByLabel("Reached us at");
  const shown = Date.parse(`${await field.inputValue()}+05:30`);
  expect(Math.abs(Date.now() - shown)).toBeLessThan(120_000);
  await expect(field.locator("xpath=..")).toContainText("In India time");
  await field.fill("2026-01-02T10:00");
  await page.getByLabel("Name of the court or office").fill("Test court");
  await page.getByLabel("Case or letter number").fill("T 1");
  await page.getByLabel("Its id").fill(`${ID}2`);
  await page.getByLabel("What it asks for").fill("Remove the offer");
  await page.getByRole("button", { name: "Save the order" }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]!.receivedAt).toBe("2026-01-02T04:30:00.000Z");
  await page.context().close();
});

test("an incident tells people only the saved words, and keeps when the Board was first told", async ({ browser }) => {
  const page = await open(browser, "admin");
  const saved = {
    id: `${ID}1`,
    number: 1,
    title: "Test incident",
    whatHappened: "Something went wrong",
    severity: "high",
    personalData: true,
    noticedAt: "2026-01-02T04:30:00Z",
    certInDue: "2026-01-02T10:30:00Z",
    certInToldAt: null,
    boardDue: "2026-01-05T04:30:00Z",
    boardToldAt: null as string | null,
    boardReportAt: null,
    messageEn: "Please change your password today.",
    messageHi: "कृपया आज अपना पासवर्ड बदलें।",
    tellPeopleAt: null,
    closedAt: null,
    lessons: null,
    people: 3,
    told: 0,
  };
  await answer(page, "**/v1/staff/incidents", () => ({ items: [saved] }));
  const sent = await answer(page, `**/v1/staff/incidents/${ID}1`, saved, "PATCH");
  await page.goto("/en/staff/incidents");
  await page.getByText("Work on this incident").click();
  const tell = page.getByRole("button", { name: "Tell 3 people now" });
  await expect(tell).toBeEnabled();
  const message = page.getByLabel("Message to people, in English");
  await message.fill("Please change your password now.");
  await expect(tell).toBeDisabled();
  await expect(page.getByText("Save the message before you tell people.")).toBeVisible();
  await message.fill(saved.messageEn);
  await expect(tell).toBeEnabled();

  saved.boardToldAt = "2026-01-02T05:30:00Z";
  await page.getByRole("button", { name: "The Board was told now" }).click();
  await expect(page.getByText(/Board, first message:.*11:00/)).toBeVisible();
  expect(Object.keys(sent[0]!)).toEqual(["boardToldAt"]);
  await expect(page.getByRole("button", { name: "The Board was told now" })).toHaveCount(0);
  await page.context().close();
});

test("the security log goes on past its first page", async ({ browser }) => {
  const page = await open(browser, "admin");
  const event = (id: string) => ({
    id,
    kind: "code_wrong",
    address: `192.0.2.${id}`,
    recordedAt: "2026-01-02T04:30:00Z",
  });
  const sent = await answer(
    page,
    "**/v1/staff/security-events",
    (route: Route) =>
      route.request().postDataJSON().before
        ? { items: [event("1")], next: null }
        : { items: [event("3"), event("2")], next: "here" },
    "POST",
  );
  await page.goto("/en/staff/security-log");
  await page.getByLabel("Account id").fill(`${ID}1`);
  await page.getByLabel("Reason (recorded)").fill("Asked by the person");
  await page.getByRole("button", { name: "Show a year of events" }).click();
  await expect(page.getByText("Wrong code")).toHaveCount(2);
  await page.getByRole("button", { name: "Show older events" }).click();
  await expect(page.getByText("Wrong code")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Show older events" })).toHaveCount(0);
  expect(sent[1]).toMatchObject({ accountId: `${ID}1`, reason: "Asked by the person", before: "here" });
  await page.context().close();
});

test("a reviewer sees the marked pages of a paper, and its file only when it has none", async ({ browser }) => {
  const page = await open(browser, "reviewer");
  const row = (at: number) => ({
    id: `${ID}${at}`,
    caseId: `${ID}${at}`,
    kind: "map",
    paperName: { en: `Paper ${at}`, hi: `Paper ${at}` },
    seller: "Someone",
    since: "2026-01-02T04:30:00Z",
    documentId: `${ID}${at}`,
  });
  await answer(page, /\/v1\/staff\/queues\/papers/, { items: [row(1), row(2)], next: null });
  await answer(page, "**/v1/staff/access", {}, "POST");
  const link = (at: number) => `/v1/documents/${ID}${at}`;
  await answer(page, `**${link(1)}/link`, {
    url: `${link(1)}/file`,
    pages: [`${link(1)}/pages/1`, `${link(1)}/pages/2`],
  });
  await answer(page, `**${link(2)}/link`, { url: `${link(2)}/file` });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"/>';
  await page.route(`**${link(1)}/pages/*`, (route) => route.fulfill({ contentType: "image/svg+xml", body: svg }));
  await page.goto("/en/staff/papers");
  const items = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: /^Paper \d$/ }) });
  for (const at of [0, 1]) await items.nth(at).getByRole("button", { name: "Ask to see the paper" }).click();
  await expect(items.nth(0).getByRole("img", { name: /^Page \d of the paper$/ })).toHaveCount(2);
  await expect(items.nth(0).getByRole("link", { name: /Open the paper/ })).toHaveCount(0);
  await expect(items.nth(1).getByRole("link", { name: /Open the paper/ })).toHaveAttribute("href", `${link(2)}/file`);
  await page.context().close();
});

test("a typed price survives a new version of the offer that did not touch it", async ({ browser }) => {
  const page = await open(browser, "broker");
  await page.goto("/en/account");
  const { items } = await (await page.request.get("/v1/me/offers")).json();
  const { id } = items.find(
    (item: { intent: string; status: string }) => item.intent === "sale" && item.status === "live",
  );
  let more = {};
  await page.route(`**/v1/offers/${id}`, async (route) => {
    const reply = await route.fetch();
    const offer = await reply.json();
    await route.fulfill({ response: reply, json: { ...offer, ...more } });
  });
  await page.goto(`/en/account/offers/${id}`);
  const price = page.getByLabel("Price", { exact: true });
  const words = page.getByLabel("Description", { exact: true });
  await price.fill("77 lakh");
  await words.fill("Typed and not saved");
  await expect(page.getByText("₹77,00,000")).toBeVisible();

  more = { version: 9999, description: "Changed by a colleague" };
  await page.reload();
  await expect(price).toHaveValue("77 lakh");
  await expect(words).toHaveValue("Changed by a colleague");
  await page.context().close();
});

test("a manager of an office reads how its sign-in stands and is not asked for a secret", async ({ browser }) => {
  for (const role of ["manager", "owner"]) {
    const page = await open(browser, "broker");
    await answer(page, "**/v1/features", { partners: true });
    await answer(page, "**/v1/office", { office: { id: `${ID}1` }, me: { role } });
    await answer(page, "**/v1/office/keys", { items: [] });
    await answer(page, "**/v1/office/addresses", { items: [], failed: [] });
    await answer(page, "**/v1/office/sign-in", { signIn: null, redirectUrl: "https://example.in/back" });
    await page.goto("/en/account/partners");
    await expect(page.getByText("https://example.in/back")).toBeVisible();
    await expect(page.getByLabel("Client secret")).toHaveCount(role === "owner" ? 1 : 0);
    await expect(page.getByText("Only the owner of the office can set this up")).toHaveCount(role === "owner" ? 0 : 1);
    await page.context().close();
  }
});

test("a stopped import asks for no answer that it cannot take", async ({ browser }) => {
  for (const state of ["failed", "done"]) {
    const page = await open(browser, "broker");
    const candidates = [{ id: `${ID}2`, typedAddress: "Lane 3", areaSqft: 900, metres: 12 }];
    await answer(page, `**/v1/imports/${ID}1`, {
      id: `${ID}1`,
      fileName: "homes.csv",
      state,
      rowsTotal: 1,
      rowsWrong: 0,
      createdAt: "2026-01-02T04:30:00Z",
      stoppedCode: state === "failed" ? "RESTRICTED" : null,
      archiveReady: false,
      counts: { match: 1 },
      rows: [
        {
          line: 2,
          state: "match",
          problems: [{ field: "address", code: "match", candidates }],
          pictures: [],
          offerId: null,
          address: "Lane 3",
        },
      ],
      day: { perDay: 10, left: 10 },
    });
    await page.goto(`/en/account/import/${ID}1`);
    await expect(page.getByText("Your answer is needed")).toBeVisible();
    await expect(page.getByRole("button", { name: "It is another place" })).toHaveCount(state === "done" ? 1 : 0);
    await page.context().close();
  }
});

test("one paper and one press serve a whole file", async ({ browser }) => {
  const page = await open(browser, "broker");
  await answer(page, `**/v1/imports/${ID}1`, {
    id: `${ID}1`,
    fileName: "tower.csv",
    state: "done",
    rowsTotal: 60,
    rowsWrong: 0,
    createdAt: "2026-01-02T04:30:00Z",
    stoppedCode: null,
    archiveReady: false,
    counts: { made: 60 },
    rows: [],
    day: { perDay: 100, left: 40 },
  });
  // The second answer carries on after the last listing that lacked something.
  const replies = [
    { sent: 49, lacking: [{ id: `${ID}7`, code: "INCOMPLETE" }], more: true },
    { sent: 10, lacking: [], more: false },
  ];
  const sent = await answer(page, `**/v1/imports/${ID}1/submit`, () => replies.shift(), "POST");
  await page.goto(`/en/account/import/${ID}1`);
  await page.getByRole("button", { name: "Send all for checking" }).click();
  await expect(page.getByText("59 sent, 1 lack something.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Complete listing 1" })).toHaveAttribute(
    "href",
    `/en/account/offers/${ID}7`,
  );
  expect(sent.map((body) => body.after)).toEqual([undefined, `${ID}7`]);
  await page.context().close();
});

test("a reviewer approves the finished listings of one file together", async ({ browser }) => {
  const page = await open(browser, "reviewer");
  const row = {
    caseId: `${ID}1`,
    offerId: `${ID}1`,
    kind: "approval",
    reason: "to_approve",
    mark: "0a",
    propertyId: `${ID}5`,
  };
  await answer(page, "**/v1/staff/queues/listings*", {
    items: [{ ...row, since: "2026-01-02T04:30:00Z", importId: `${ID}9`, uploadWaiting: 3 }],
    next: null,
  });
  await answer(page, `**/v1/staff/offers/${ID}1/summary`, {
    ...{ id: `${ID}1`, propertyId: `${ID}5`, sellerId: `${ID}6`, seller: "Asha", sellerRole: "owner", intent: "sale" },
    ...{ sellerSince: "2026-01-01", pricePaise: 400000000, usualPaise: null, brokeragePaise: null, description: "" },
    ...{ type: "apartment", typedAddress: "Tower A", areaSqft: 900, bedrooms: 2, latitude: 21.25, longitude: 81.63 },
    ...{
      boundaryGeojson: null,
      nameEn: "Raipur",
      nameHi: null,
      earlierPublic: 0,
      earlierRemoved: 0,
      upheld: 0,
      deals: 0,
    },
    ...{ signals: [], liveCheckAsked: null, mayAskCheck: false, captureAsked: null, captureAnsweredAt: null },
    ...{ capture: null, checks: [], media: [] },
  });
  const unit = (number: number, waits: string[]) => ({
    offerId: `${ID}${number}`,
    typedAddress: `Tower A, unit ${number}`,
    type: "apartment",
    intent: "sale",
    pricePaise: 400000000,
    areaSqft: 900,
    bedrooms: 2,
    photos: 3,
    photo: null,
    open: waits,
    mark: "0a",
  });
  const items = [unit(1, []), unit(2, []), unit(3, ["location"])];
  await answer(page, `**/v1/staff/uploads/${ID}9`, { seller: "Asha", most: 100, items });
  const sent = await answer(page, `**/v1/staff/uploads/${ID}9/approve`, { approved: 1 }, "POST");
  await page.goto("/en/staff/listings");
  await page.getByText("3 listings of the same file wait").click();
  await expect(page.getByLabel("Tower A, unit 3")).toBeDisabled();
  await page.getByLabel("Tower A, unit 2").uncheck();
  const group = page.locator("details[open]");
  await group.getByLabel("Reason", { exact: true }).fill("Looked at each photo and price.");
  await group.getByRole("button", { name: "Approve these 1" }).click();
  await expect.poll(() => sent.map((body) => body.offers)).toEqual([[{ offerId: `${ID}1`, mark: "0a" }]]);
  await page.context().close();
});

test("a reviewer looks a RERA number up again", async ({ browser }) => {
  const page = await open(browser, "reviewer");
  const row = { id: `${ID}1`, caseId: `${ID}1`, kind: "rera_agent", reference: "CG/AG/77", name: "Bina", office: null };
  await answer(page, "**/v1/staff/queues/registrations*", {
    items: [{ ...row, since: "2026-01-02T04:30:00Z", expiresAt: "2027-06-01T00:00:00Z" }],
    next: null,
  });
  const sent = await answer(page, `**/v1/staff/registrations/${ID}1/decision`, { result: "revoked" }, "POST");
  await page.goto("/en/staff/registrations");
  await expect(page.getByText("CG/AG/77")).toBeVisible();
  await page.getByLabel("Reason", { exact: true }).fill("The register shows it as withdrawn.");
  await page.getByRole("button", { name: "No longer: withdraw it" }).click();
  await expect.poll(() => sent).toEqual([{ result: "failed", reason: "The register shows it as withdrawn." }]);
  await page.context().close();
});

test("a draft of state rules knows which version it came from and loses no rule", async ({ browser }) => {
  const page = await open(browser, "admin");
  const version = (number: number) => ({
    id: `${ID}${number}`,
    version: number,
    stateCode: "ZX",
    openToPublic: false,
    rules: {
      name: { en: "Test State", hi: "परीक्षण राज्य" },
      reminders: { sale: { en: [], hi: [] }, rent: { en: [], hi: [] }, land: { en: [], hi: [] } },
      registerLook: true,
    },
    sources: [],
    reviewedBy: "A. Tester",
    effectiveFrom: "2026-01-01",
  });
  let items = [version(3)];
  await answer(page, "**/v1/staff/state-rules", () => ({ items, proposals: [], waiting: {} }));
  const sent = await answer(page, "**/v1/staff/state-rules", () => ({ version: 5 }), "POST");
  await page.goto("/en/staff/rules");
  await page.getByText("Rules and sources", { exact: true }).click();
  await expect(page.getByText("The program may ask the state's register")).toBeVisible();
  await page.getByRole("button", { name: "Start a new version from this" }).click();
  await page.getByLabel("Starts on").fill("2026-02-01");
  await page.getByLabel("Lawyer who reviewed it").fill("A. Tester");
  // Someone else's version arrives with the next answer of the server.
  items = [version(4), version(3)];
  for (const reason of ["The first save", "The second save"]) {
    await page.getByLabel("Reason for this version").fill(reason);
    await page.getByRole("button", { name: "Save the new version" }).click();
    await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
    await expect(page.getByText("ZX, version 4")).toBeVisible();
  }
  expect(sent.map((body) => body.baseVersion)).toEqual([3, 5]);
  expect(sent[0]!.rules).toMatchObject({ registerLook: true, name: { en: "Test State" } });
  await page.context().close();
});
