import { type Browser, expect, type Page, test } from "@playwright/test";
import { inspect } from "./inspect";
import { stateOf } from "./people";

/** Written by the sign-in setup once the demonstration data has a second administrator. */
const SECOND_ADMIN = "test-results/.people/secondAdmin.json";
const PATHS = ["/staff/rules", "/staff/places", "/staff/people", "/staff/professionals"];

async function open(browser: Browser, storageState: string, path: string): Promise<Page> {
  const context = await browser.newContext({ storageState, baseURL: process.env.E2E_URL });
  const page = await context.newPage();
  await page.goto(path);
  return page;
}

const digits = (count: number) =>
  Math.floor(Math.random() * 10 ** count)
    .toString()
    .padStart(count, "0");

for (const lang of ["en", "hi"] as const) {
  test(`staff administration screens, ${lang}`, async ({ browser, contextOptions, isMobile, viewport, userAgent }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext({
      ...contextOptions,
      isMobile,
      viewport,
      userAgent,
      storageState: stateOf("admin"),
    });
    const page = await context.newPage();
    const faults: string[] = [];
    for (const path of PATHS) faults.push(...(await inspect(page, `/${lang}${path}`)));
    expect(faults).toEqual([]);
    await context.close();
  });
}

test("two administrators open a test state together", async ({ browser, isMobile }) => {
  test.setTimeout(180_000);
  // Both screen sizes share one database, so each has a state of its own.
  const code = isMobile ? "ZY" : "ZZ";
  const id = code.toLowerCase();
  const first = await open(browser, stateOf("admin"), "/en/staff/places");
  const second = await open(browser, SECOND_ADMIN, "/en/staff/places");

  const fileName = `places-${code}-${digits(6)}.csv`;
  const csv = [
    "code,kind,state,district,name_en,latitude,longitude",
    `e2e-${id}-state,state,${code},,Test State ${code},22,80`,
    `e2e-${id}-city,city,${code},Test District ${code},Test City ${code},22.1,80.1`,
  ].join("\n");
  await first.getByLabel("CSV file").setInputFiles({ name: fileName, mimeType: "text/csv", buffer: Buffer.from(csv) });
  await first.getByLabel("Reason for the import").fill("Places of the test state");
  await first.getByRole("button", { name: "Check the file" }).click();
  const sent = first.getByRole("listitem").filter({ hasText: fileName });
  await expect(sent).toContainText("another administrator must approve");
  await expect(sent.getByRole("button", { name: "Approve" })).toHaveCount(0);

  await second.reload();
  const file = second.getByRole("listitem").filter({ hasText: fileName });
  await file.getByRole("button", { name: "List of differences" }).click();
  await expect(file).toContainText(`Test City ${code}`);
  await file.getByLabel("Reason", { exact: true }).fill("The list is right");
  await file.getByRole("button", { name: "Approve" }).click();
  await expect(file).toContainText("Added");

  await first.goto("/en/staff/rules");
  await first.getByLabel("State code", { exact: true }).fill(code);
  await first.getByLabel("Name of the state in English").fill(`Test State ${code}`);
  await first.getByLabel("Name of the state in Hindi").fill("परीक्षण राज्य");
  await first.getByLabel("Starts on").fill("2026-01-01");
  await first.getByLabel("Lawyer who reviewed it").fill("A. Tester, advocate");
  await first.getByRole("button", { name: "Add a source" }).click();
  await first.getByLabel("Source", { exact: true }).fill("Test notification");
  await first.getByLabel("Source address").fill("https://example.org/notification");
  await first.getByLabel("Checked on").fill("2026-01-01");
  await first.getByLabel("Open this state to the public").check();
  await expect(first.getByText("Still empty:")).toBeVisible();
  await first.getByLabel("Reason for this version").fill("Open the test state");
  await first.getByRole("button", { name: "Save the new version" }).click();
  await expect(first.getByText("Sent. Another administrator must approve it.")).toBeVisible();
  const own = first.getByRole("listitem").filter({ has: first.getByRole("heading", { name: `${code}: open` }) });
  await expect(own.getByRole("button", { name: "Approve" })).toHaveCount(0);

  const approve = async (change: string) => {
    await second.goto("/en/staff/rules");
    const proposal = second
      .getByRole("listitem")
      .filter({ has: second.getByRole("heading", { name: `${code}: ${change}` }) });
    await proposal.getByLabel("Reason", { exact: true }).fill("Read and agreed");
    await proposal.getByRole("button", { name: "Approve" }).click();
    await expect(proposal).toHaveCount(0);
  };
  await approve("open to the public");
  const latest = second
    .getByRole("listitem")
    .filter({ hasText: `${code}, version` })
    .first();
  await expect(latest.getByText("Open", { exact: true })).toBeVisible();

  // Closed again, so that other tests see only the real states.
  await first.reload();
  const version = first
    .getByRole("listitem")
    .filter({ hasText: `${code}, version` })
    .first();
  await version.getByText("Rules and sources", { exact: true }).click();
  await version.getByRole("button", { name: "Start a new version from this" }).click();
  await first.getByLabel("Starts on").fill("2026-01-01");
  await first.getByLabel("Lawyer who reviewed it").fill("A. Tester, advocate");
  await first.getByLabel("Open this state to the public").uncheck();
  await first.getByLabel("Reason for this version").fill("Close the test state");
  await first.getByRole("button", { name: "Save the new version" }).click();
  await expect(first.getByText("Sent. Another administrator must approve it.")).toBeVisible();
  await approve("close to the public");

  for (const page of [first, second]) await page.context().close();
});

/** A person of this test alone, because a ban and a removed role end their sessions. */
async function newPerson(browser: Browser) {
  const context = await browser.newContext({ baseURL: process.env.E2E_URL });
  const page = await context.newPage();
  const phone = `8${digits(9)}`;
  const name = `Person ${digits(6)}`;
  await page.goto("/en/sign-in?next=/en/account");
  await page.getByLabel(/mobile/i).fill(phone);
  await page.getByRole("button", { name: /code/i }).click();
  await expect(page.getByLabel(/code/i)).toBeVisible();
  const { text } = await (await page.request.get(`/v1/dev/last-text?to=${phone}`)).json();
  await page.getByLabel(/code/i).fill(/\b\d{6}\b/.exec(text)![0]);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("I am 18 or over.").check();
  await page.getByRole("button", { name: "Create my account" }).click();
  await page.waitForURL((url) => url.pathname === "/en/account");
  await context.close();
  return { phone, name };
}

test("a role, a ban and its end each need a second administrator", async ({ browser }) => {
  test.setTimeout(180_000);
  const person = await newPerson(browser);
  const first = await open(browser, stateOf("admin"), "/en/staff/people");
  const second = await open(browser, SECOND_ADMIN, "/en/staff/approvals");

  const find = async () => {
    await first.goto("/en/staff/people");
    await first.getByLabel("Mobile number, email or account id").fill(person.phone);
    await first.getByLabel("Why you are looking (recorded)").fill("Test of the staff pages");
    await first.getByRole("button", { name: "Find", exact: true }).click();
    await expect(first.getByRole("heading", { name: person.name })).toBeVisible();
  };
  const ask = async (label: string, button: string) => {
    await find();
    const reason = `${button} ${digits(6)}`;
    await first.getByLabel(label).fill(reason);
    await first.getByRole("button", { name: button, exact: true }).click();
    await expect(first.getByText(/Sent\. An administrator/)).toBeVisible();
    await second.goto("/en/staff/approvals");
    const approval = second.getByRole("listitem").filter({ hasText: reason });
    await approval.getByRole("button", { name: "Approve" }).click();
    await expect(approval).toHaveCount(0);
  };

  await ask("Reason for giving the role", "Give Support");
  await ask("Reason for taking it away", "Take away Support");
  await ask("Reason for this decision", "Ask for a ban");
  await ask("Reason for this decision", "Ask to lift the ban");
  await find();
  await expect(first.getByRole("button", { name: "Restrict", exact: true })).toBeVisible();

  for (const page of [first, second]) await page.context().close();
});

test("an administrator applies a correction", async ({ browser }) => {
  const buyer = await open(browser, stateOf("buyer"), "/en/account");
  const details = `My name, request ${digits(6)}`;
  const asked = await buyer.request.post("/v1/me/data-requests", {
    headers: { origin: process.env.E2E_URL! },
    // The same name again, so that other tests are not disturbed.
    data: { kind: "correct", field: "name", value: "Demo Buyer", details },
  });
  expect(asked.ok(), await asked.text()).toBe(true);

  const admin = await open(browser, stateOf("admin"), "/en/staff/data-requests");
  const request = admin.getByRole("listitem").filter({ hasText: details });
  await expect(request).toContainText("Demo Buyer");
  await request.getByLabel("Reason", { exact: true }).fill("Matches the identity card");
  await request.getByRole("button", { name: "Apply the correction" }).click();
  await expect(request).toHaveCount(0);

  for (const page of [buyer, admin]) await page.context().close();
});

test("a partner is added with contact and licence end, and taken off the list", async ({ browser }) => {
  const admin = await open(browser, stateOf("admin"), "/en/staff/professionals");
  const name = `Partner ${digits(6)}`;
  const add = admin.locator("form").last();
  await add.getByLabel("Name", { exact: true }).fill(name);
  await add.getByLabel("Licence number").fill("BAR/123");
  await add.getByLabel("Licence ends on").fill("2030-01-31");
  await add.getByLabel("Mobile number or email").fill(`8${digits(9)}`);
  await add.getByLabel("How you checked").fill("Checked on the bar council list");
  await add.getByRole("button", { name: "Add", exact: true }).click();

  const partner = admin.getByRole("listitem").filter({ has: admin.getByRole("heading", { name }) });
  await expect(partner).toContainText("Licence ends");
  await partner.getByText("Change", { exact: true }).click();
  await partner.getByLabel("On the list").uncheck();
  await partner.getByLabel("How you checked").fill("Asked to be taken off");
  await partner.getByRole("button", { name: "Save the changes" }).click();
  await expect(partner).toContainText("Off the list");
  await admin.context().close();
});
