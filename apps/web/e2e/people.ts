import { type Browser, type BrowserContextOptions, devices, expect, type Page } from "@playwright/test";

/** The invented people of the demonstration data. */
export const PEOPLE = {
  owner: "9000000001",
  broker: "9000000002",
  buyer: "9000000004",
  reviewer: "9000000005",
  secondReviewer: "9000000006",
  admin: "9000000007",
  secondAdmin: "9000000008",
} as const;
export type Who = keyof typeof PEOPLE;

export const stateOf = (who: Who) => `test-results/.people/${who}.json`;
/** For tests that answer a request themselves: what passes through a worker never comes to them. */
export const noWorker = { serviceWorkers: "block" } as const;
/** The same for what a page of the account or the staff opens with: the page asks for it and does not bring it. */
export const asksItself = { ...noWorker, extraHTTPHeaders: { "x-answers": "none" } } as const;

/*
 * What the whole journeys share. Every person and property is new each time, so the journeys
 * pass again on the same database and in any order.
 */

/** A weak mobile connection: about 1.6 Mbit/s down, 750 kbit/s up and a long way to the server. */
const SLOW = { offline: false, latency: 400, downloadThroughput: 200_000, uploadThroughput: 94_000 };

/** For what has to cross that connection, or wait for the worker. */
export const see = expect.configure({ timeout: 45_000 });

export const digits = (count: number) =>
  Math.floor(Math.random() * 10 ** count)
    .toString()
    .padStart(count, "0");

export const daysAhead = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");
export const paper = { name: "paper.pdf", mimeType: "application/pdf", buffer: PDF };

/** A small Android phone on a slow network. `large`: the reader has set text to twice its size. */
export async function phone(browser: Browser, { large = false, slow = true } = {}): Promise<Page> {
  const context = await browser.newContext({
    ...devices["Galaxy S8"],
    baseURL: process.env.E2E_URL,
    locale: "en-IN",
    timezoneId: "Asia/Kolkata",
  });
  const page = await context.newPage();
  await page.addLocatorHandler(page.locator("dialog.own-ask"), (box) => box.locator("[value=yes]").click());
  const session = await context.newCDPSession(page);
  if (slow) {
    await session.send("Network.enable");
    await session.send("Network.emulateNetworkConditions", SLOW);
  }
  if (large) await session.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
  return page;
}

/** Waits until the scripts have arrived, or a slow page loses what is typed into it. */
export const go = (page: Page, path: string) => page.goto(path, { waitUntil: "networkidle" });

/** Nothing may be wider than the screen. */
export async function fits(page: Page) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide, `${new URL(page.url()).pathname} is wider than the screen`).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
}

export const lastText = async (page: Page, to: string): Promise<string> =>
  (await (await page.request.get(`/v1/dev/last-text?to=${to}`)).json()).text;
export const codeIn = async (page: Page, to: string) => /\b\d{6}\b/.exec(await lastText(page, to))![0];

export interface Person {
  page: Page;
  phone: string;
  name: string;
}

/** Someone new signs up in Hindi. */
export async function newPerson(browser: Browser, role: string, options?: Parameters<typeof phone>[1]) {
  const page = await phone(browser, options);
  const number = `7${digits(9)}`;
  const name = `${role} ${digits(6)}`;
  await go(page, "/hi/sign-in?next=/hi/account");
  await page.getByLabel(/मोबाइल/).fill(number);
  await page.getByRole("button", { name: "कोड भेजें" }).click();
  await see(page.getByLabel("6 अंकों का कोड")).toBeVisible();
  await page.getByLabel("6 अंकों का कोड").fill(await codeIn(page, number));
  await page.getByLabel("आपका नाम").fill(name);
  await page.getByLabel("मेरी उम्र 18 साल या अधिक है।").check();
  await page.getByRole("button", { name: "मेरा खाता बनाएँ" }).click();
  await page.waitForURL((url) => url.pathname === "/hi/account");
  return { page, phone: number, name } satisfies Person;
}

export type Kind = "house" | "flat" | "plot" | "project" | "pg";

const TYPE: Record<Kind, string> = {
  house: "मकान",
  flat: "फ़्लैट",
  plot: "प्लॉट",
  project: "प्रोजेक्ट",
  pg: "पीजी या हॉस्टल",
};
const between = (low: number, high: number) => String(low + Math.floor(Math.random() * (high - low)));

/** The corners of a plot, put under the pin while the map is moved with its keys. Gives the size in square feet. */
async function drawBoundary(page: Page) {
  await page.getByRole("button", { name: "सीमा बनाएँ" }).click();
  const map = page.getByRole("application", { name: "सीमा बनाने का नक्शा" });
  // This button of the map itself appears once the map can be moved.
  await see(page.getByRole("button", { name: "बीच में कोना लगाएँ" })).toBeVisible();
  const corners: [longitude: number, latitude: number][] = [];
  for (const key of ["Shift+ArrowRight", "Shift+ArrowUp", "Shift+ArrowLeft", "Shift+ArrowDown"]) {
    const middle = (await map.locator("[data-map=stand-in]").getAttribute("data-center"))!;
    corners.push(middle.split(",").map(Number) as [number, number]);
    await page.getByRole("button", { name: "निशान की जगह कोना रखें" }).click();
    await map.press(key);
  }
  await page.getByRole("button", { name: "हो गया" }).click();
  await see(page.getByText("4 कोने")).toBeVisible();
  const [first, , third] = corners;
  const wide = Math.abs(third![0] - first![0]) * 111_320 * Math.cos((first![1] * Math.PI) / 180);
  return Math.round(wide * Math.abs(third![1] - first![1]) * 111_320 * 10.764);
}

/** The three steps of listing, up to the new draft. The pin, numbers and size differ each time. */
export async function list(page: Page, kind: Kind, role: string, intent: "sale" | "rent" = "sale") {
  const number = digits(6);
  const address = `${TYPE[kind]} ${number}, नहर रोड, टाटीबंध, रायपुर`;
  await go(page, "/hi/list");
  for (const choice of [intent === "sale" ? "बिक्री" : "किराया", TYPE[kind], role]) {
    await page.locator("main").getByText(choice, { exact: true }).click();
  }
  await fits(page);
  await page.getByRole("button", { name: "आगे बढ़ें" }).click();
  await page.getByRole("combobox", { name: /locality or village|इलाका या गाँव/i }).pressSequentially("टाटीबंध");
  await page.getByRole("option", { name: /टाटीबंध/ }).click();
  await page.getByLabel("पूरा पता").fill(address);
  await page.getByLabel("पिन कोड").fill("492099");
  for (const label of ["अक्षांश", "देशांतर"]) {
    const field = page.getByLabel(label);
    await field.fill((Number(await field.inputValue()) + 0.001 + Math.random() * 0.008).toFixed(6));
  }
  await page.getByRole("button", { name: "निशान संपत्ति पर है" }).click();
  await fits(page);
  await page.getByRole("button", { name: "आगे बढ़ें" }).click();

  const area = page.getByLabel("क्षेत्रफल", { exact: true });
  if (kind === "house") {
    await page.getByLabel("मकान या इमारत नंबर").fill(number);
    await page.getByLabel("सड़क या गली").fill("नहर रोड");
    await area.fill(between(800, 4800));
    await page.getByLabel("बेडरूम").fill("3");
  } else if (kind === "pg") {
    await page.getByLabel("पीजी का नाम, यदि हो").fill(`सागर पीजी ${number}`);
    await page.getByLabel("मकान या इमारत नंबर").fill(number);
    await page.getByLabel("सड़क या गली").fill("नहर रोड");
    await page.getByLabel("पूरे घर का क्षेत्रफल").fill(between(1200, 4800));
  } else if (kind === "flat") {
    await page.getByLabel("इमारत या प्रोजेक्ट").fill(`सागर भवन ${number}`);
    await page.getByLabel("फ़्लैट या यूनिट नंबर").fill(between(101, 999));
    await area.fill(between(600, 2600));
    await page.getByLabel("बेडरूम").fill("2");
  } else if (kind === "plot") {
    await page.getByLabel("खसरा नंबर").fill(`${between(1, 900)}/${number}`);
    await area.fill(String(await drawBoundary(page)));
  } else {
    await page.getByLabel("प्रोजेक्ट का नाम").fill(`सागर विहार ${number}`);
    await page.getByLabel("रेरा नंबर", { exact: true }).fill(`PCGRERA${number}`);
    await area.fill(between(40_000, 90_000));
  }
  await page.getByLabel(/ठीक जगह सबको दिखाएँ/).check();
  await fits(page);
  await page.getByRole("button", { name: "आगे बढ़ें" }).click();
  await page.waitForURL(/\/hi\/account\/offers\/[0-9a-f-]{36}$/);
  return { address, offerPath: new URL(page.url()).pathname };
}

export async function giveSaleTerms(page: Page) {
  await page.getByLabel("कीमत", { exact: true }).fill("45 लाख");
  // Only a broker is asked for it.
  const brokerage = page.getByLabel("ग्राहक से ब्रोकरेज");
  if (await brokerage.isVisible()) await brokerage.fill("0");
  await saveTerms(page);
}

/** Returns the rent in rupees, by which the offer can be searched for. */
export async function giveRentTerms(page: Page) {
  const rent = between(11_000, 29_000);
  await page.getByLabel("किराया प्रति माह").fill(rent);
  // Only a broker is asked for it.
  const brokerage = page.getByLabel("ग्राहक से ब्रोकरेज");
  if (await brokerage.isVisible()) await brokerage.fill("0");
  await page.getByLabel("जमा राशि").fill(String(Number(rent) * 2));
  await page.getByLabel("रखरखाव प्रति माह").fill("0");
  await page.getByLabel("कब से उपलब्ध").fill(daysAhead(14));
  await page.getByLabel("नोटिस के दिन").fill("30");
  await saveTerms(page);
  return rent;
}

/** The question on tribal land, and for a sale of one property the four on ownership. */
export async function giveAnswers(page: Page, no = "नहीं", yes = "हाँ") {
  const answer = (question: RegExp, text: string) =>
    page.getByRole("group", { name: question }).last().getByRole("radio", { name: text, exact: true }).check();
  await answer(/^(Has a tribal owner|क्या यह ज़मीन कभी)/, no);
  if (!(await page.getByRole("group", { name: /^(Ownership|मालिकाना)$/ }).count())) return;
  await answer(/^(Do all owners agree|क्या सभी मालिक)/, yes);
  await answer(/^(Has an owner named|क्या कागज़ों में)/, no);
  await answer(/^(Is a loan open|क्या इस संपत्ति पर)/, no);
  await answer(/^(Is there a court case|क्या इस पर कोई मुकदमा)/, no);
}

async function saveTerms(page: Page) {
  await page.getByLabel("विवरण", { exact: true }).fill("तीन कमरे, छोटा बगीचा और ढकी हुई पार्किंग।");
  await giveAnswers(page);
  await page.getByRole("button", { name: "सहेजें", exact: true }).click();
  await see(page.getByText("सहेजा गया।", { exact: true })).toBeVisible();
  await fits(page);
}

/** Pictures that nobody else has, so the check for copied photos stays quiet. */
export async function pictures(page: Page, count: number) {
  const made = await page.evaluate(
    (many) =>
      Array.from({ length: many }, () => {
        const canvas = document.createElement("canvas");
        canvas.width = 1200;
        canvas.height = 900;
        const pen = canvas.getContext("2d")!;
        for (let x = 0; x < 12; x++) {
          for (let y = 0; y < 9; y++) {
            pen.fillStyle = `hsl(${Math.random() * 360} 60% ${20 + Math.random() * 60}%)`;
            pen.fillRect(x * 100, y * 100, 100, 100);
          }
        }
        return canvas.toDataURL("image/jpeg", 0.8).split(",")[1]!;
      }),
    count,
  );
  return made.map((data, index) => ({
    name: `photo-${index}.jpg`,
    mimeType: "image/jpeg",
    buffer: Buffer.from(data, "base64"),
  }));
}

export const addPhotos = async (page: Page) => page.getByLabel("फ़ाइलें चुनें").setInputFiles(await pictures(page, 3));

export async function send(page: Page) {
  const button = page.getByRole("button", { name: "जाँच के लिए भेजें" });
  await expect(button).toBeEnabled({ timeout: 90_000 });
  await button.click();
  await see(page.getByText("जाँच चल रही है").first()).toBeVisible();
}

type SignedIn = BrowserContextOptions["storageState"];

export async function staffPage(browser: Browser, path: string, as: SignedIn = stateOf("reviewer")) {
  const context = await browser.newContext({ storageState: as, baseURL: process.env.E2E_URL });
  const page = await context.newPage();
  await page.goto(path);
  return page;
}

/** For a stack of its own, where nobody is signed in yet. */
export async function signInState(browser: Browser, number: string) {
  const context = await browser.newContext({ baseURL: process.env.E2E_URL });
  const page = await context.newPage();
  await go(page, "/en/sign-in?next=/en/account");
  await page.getByLabel(/mobile/i).fill(number);
  await page.getByRole("button", { name: /code/i }).click();
  await expect(page.getByLabel(/code/i)).toBeVisible();
  await page.getByLabel(/code/i).fill(await codeIn(page, number));
  await page.waitForURL((url) => url.pathname === "/en/account");
  const state = await context.storageState();
  await context.close();
  return state;
}

/** The kind of a paper starts with a capital letter, and a note about another paper does not. */
export const exactly = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

/** A reviewer passes one waiting check, found by what only its row says. */
export async function pass(
  browser: Browser,
  queue: "verifications" | "authority",
  words: string[],
  { endsOn, as }: { endsOn?: string; as?: SignedIn } = {},
) {
  const page = await staffPage(browser, `/en/staff/${queue}`, as);
  let row = page.getByRole("listitem");
  for (const text of words) row = row.filter({ hasText: exactly(text) });
  if (endsOn) await row.getByLabel("Ends on").fill(endsOn);
  await row.getByLabel("Reason", { exact: true }).fill("कागज़ वही बताता है जो कहा गया था।");
  await row.getByRole("button", { name: "Pass", exact: true }).click();
  await see(row).toHaveCount(0);
  await page.context().close();
}

/** What the seller makes on the spot, sent the way the camera page sends it. The page itself has its own test. */
export async function capture(page: Page) {
  const id = /offers\/([\w-]+)/.exec(page.url())![1];
  const { latitude, longitude } = await (await page.request.get(`/v1/offers/${id}`)).json();
  const headers = () => ({ origin: new URL(page.url()).origin, "idempotency-key": crypto.randomUUID() });
  const post = async (path: string, data: object) =>
    (await page.request.post(`/v1${path}`, { headers: headers(), data })).json();
  if (!(await (await page.request.get(`/v1/offers/${id}/capture`)).json()).needed) return;
  const { token } = await post(`/offers/${id}/capture`, {});
  const film = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(500, 1)]);
  const files = [
    ...(await pictures(page, 3)).map(({ buffer }) => ["photo", buffer] as const),
    ["video", film] as const,
  ];
  for (const [kind, data] of files) {
    const reply = await page.request.post("/v1/capture/files", {
      headers: {
        ...headers(),
        "content-type": "application/octet-stream",
        "x-capture": JSON.stringify({ token, kind, latitude, longitude, accuracyM: 8 }),
      },
      data,
    });
    expect(reply.status()).toBe(201);
  }
  expect(await post("/capture/send", { token })).toEqual({ sent: true });
}

/** A reviewer looks at the whole listing of the open offer page, once every other check has passed. */
export async function approve(page: Page, as?: SignedIn) {
  const id = /offers\/([\w-]+)/.exec(page.url())![1];
  const offer = async () => (await page.request.get(`/v1/offers/${id}`)).json();
  const ready = async () => {
    const { status, checks } = await offer();
    const reason = checks.find((check: { kind: string }) => check.kind === "approval")?.reason;
    return status === "live" || reason === "to_approve";
  };
  if (
    !(await offer()).checks.some(
      (check: { kind: string; result: string }) => check.kind === "capture" && check.result === "passed",
    )
  )
    await capture(page);
  await expect.poll(ready, { timeout: 90_000 }).toBe(true);
  const { status, propertyId } = await offer();
  if (status === "live") return;
  const staff = await staffPage(page.context().browser()!, "/en/staff/listings", as);
  const row = staff
    .getByRole("listitem")
    .filter({ has: staff.locator(`a[href$="/staff/property/${propertyId}"]`) })
    .filter({ has: staff.getByRole("button", { name: "Approve", exact: true }) });
  await row.getByLabel("Reason", { exact: true }).fill("तस्वीरें, जगह और कीमत मेल खाती हैं।");
  await row.getByRole("button", { name: "Approve", exact: true }).click();
  await see(row).toHaveCount(0);
  await staff.context().close();
}

/** Waits for the offer to be public and gives the address of its page. */
export async function publicPath(page: Page, as?: SignedIn) {
  await approve(page, as);
  await expect(page.getByText("यह प्रस्ताव सबको दिख रहा है।")).toBeVisible({ timeout: 90_000 });
  await fits(page);
  return (await page.getByRole("link", { name: "सार्वजनिक पेज खोलें" }).getAttribute("href"))!;
}

/** A new owner whose house or flat has passed every check, for those who come to look. */
export async function seller(
  browser: Browser,
  {
    kind = "house" as "house" | "flat",
    intent = "sale" as "sale" | "rent",
    slow = true,
    as = undefined as SignedIn,
  } = {},
) {
  const person = await newPerson(browser, "मालिक", { slow });
  const { page } = person;
  const made = await list(page, kind, "मालिक", intent);
  const rent = intent === "rent" ? await giveRentTerms(page) : "";
  if (intent === "sale") await giveSaleTerms(page);
  await page.getByLabel("फ़ाइल चुनें").setInputFiles(paper);
  await page.getByLabel("मालिकाना कागज़").setInputFiles(paper);
  await addPhotos(page);
  await send(page);
  await pass(browser, "verifications", [person.name], { as });
  await pass(browser, "authority", [made.address], { as });
  return { ...person, ...made, rent, propertyPath: await publicPath(page, as) };
}

/** Opens the message box of the only seller and sends the text that is already in it. */
export async function contact(page: Page, propertyPath: string) {
  await go(page, propertyPath);
  await page.getByRole("button", { name: /^संपर्क करें/ }).click();
  await page.getByRole("button", { name: "भेजें", exact: true }).click();
  await page.waitForURL(/\/hi\/account\/messages\//);
  return new URL(page.url()).pathname;
}

export async function write(page: Page, text: string) {
  await page.getByLabel("संदेश", { exact: true }).fill(text);
  await page.getByRole("button", { name: "भेजें", exact: true }).click();
}

export async function close(...people: (Person | Page)[]) {
  for (const who of people) await ("page" in who ? who.page : who).context().close();
}
