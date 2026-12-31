import { expect, type Page, test } from "@playwright/test";
import { asksItself, stateOf } from "./people";

test.use(asksItself);

// The server is answered for here, so that it can refuse or fail at the right moment.

const AT = "2026-01-15T10:00:00.000Z";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BROKEN = { status: 500, json: { code: "BROKEN", message: "It broke." } };

const at = (page: Page, path: string, answer: Parameters<Page["route"]>[1]) =>
  page.route((url) => url.pathname === `/v1${path}`, answer);

test.describe("an administrator", () => {
  test.use({ storageState: stateOf("admin") });

  test("a search that finds nobody does not leave the last person under it", async ({ page }) => {
    const asked: string[] = [];
    await at(page, "/staff/accounts/find", (route) => {
      const { who } = route.request().postDataJSON();
      asked.push(who);
      if (who === "nobody") return route.fulfill({ status: 404, json: { code: "NOT_FOUND", message: "Not there." } });
      const checks = { roles: [], checks: [], liveOffers: 0, upheldReports: 0 };
      const person = { id: id(1), displayName: "Asha One", status: "active", createdAt: AT, ...checks };
      return route.fulfill({ json: { ...person, restrictedReason: null, restrictedUntil: null } });
    });
    await at(page, `/staff/accounts/${id(1)}/payments`, (route) => route.fulfill({ json: { items: [] } }));
    await at(page, `/staff/accounts/${id(1)}/action`, (route) => route.fulfill({ json: {} }));
    await page.goto("/en/staff/people");
    const who = page.getByLabel("Mobile number, email or account id");
    const person = page.getByRole("heading", { name: "Asha One" });
    await who.fill("asha");
    await page.getByLabel("Why you are looking (recorded)").fill("A report");
    await page.getByRole("button", { name: "Find", exact: true }).click();
    await expect(person).toBeVisible();

    // Typing the next name must not change whom the decision is about.
    await who.fill("nobody");
    await page.getByLabel("Reason for this decision").fill("Two reports");
    await page.getByRole("button", { name: "Restrict", exact: true }).click();
    await expect.poll(() => asked).toEqual(["asha", id(1)]);
    await expect(person).toBeVisible();

    await page.getByRole("button", { name: "Find", exact: true }).click();
    await expect(page.getByText("Not there.")).toBeVisible();
    await expect(person).toHaveCount(0);
  });
});

test.describe("a reviewer", () => {
  test.use({ storageState: stateOf("reviewer") });

  test("a refused report says who answers it", async ({ page }) => {
    await at(page, "/staff/complaints/7", (route) =>
      route.fulfill({ status: 403, json: { code: "ANY_CODE", message: "Not for you." } }),
    );
    await page.goto("/en/staff/complaints/7");
    await expect(page.getByText("Not for you.")).toBeVisible();
    await expect(page.getByText("is answered by a colleague")).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  });

  test("a chat that does not open after the permission can be asked for again", async ({ page }) => {
    const report = {
      number: 7,
      category: "wrong_details",
      createdAt: AT,
      acknowledgeBy: AT,
      resolveBy: AT,
      resolvedAt: AT,
      outcome: "upheld",
      otherReports: 0,
      subjectType: "conversation",
      subjectId: id(1),
      conversationId: id(1),
      description: "Rude words",
      replies: [],
      files: [],
      group: [],
    };
    await at(page, "/staff/complaints/7", (route) => route.fulfill({ json: report }));
    await at(page, "/staff/access", (route) => route.fulfill({ status: 201, json: {} }));
    let down = true;
    const items = [{ sequence: 1, body: "The words", senderId: id(2), sentAt: AT }];
    await at(page, `/staff/conversations/${id(1)}/messages`, (route) =>
      route.fulfill(down ? BROKEN : { json: { items } }),
    );
    await page.goto("/en/staff/complaints/7");
    await page.getByLabel("Why you need to read it (recorded)").fill("To decide");
    await page.getByRole("button", { name: "Open for 30 minutes" }).click();
    await expect(page.getByText("It broke.")).toBeVisible();
    down = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("The words")).toBeVisible();
  });

  test("a next page that does not load says so", async ({ page }) => {
    await at(page, "/staff/queues/complaints", (route) => {
      if (new URL(route.request().url()).search) return route.fulfill(BROKEN);
      return route.fulfill({ json: { items: [], next: "more" } });
    });
    await page.goto("/en/staff/complaints");
    await page.getByRole("button", { name: "Next page" }).click();
    await expect(page.getByText("It broke.")).toBeVisible();
  });
});

test("a report about a reviewer is for a colleague, and names nobody", async ({ browser }) => {
  const as = async (who: "buyer" | "reviewer" | "secondReviewer") => {
    const page = await (await browser.newContext({ storageState: stateOf(who) })).newPage();
    await page.goto("/en");
    return page;
  };
  const [buyer, own, colleague] = [await as("buyer"), await as("reviewer"), await as("secondReviewer")];
  const about = await own.evaluate(async () => (await (await fetch("/v1/me")).json()).id as string);
  const number = await buyer.evaluate(async (subjectId) => {
    const report = { category: "other", subjectType: "account", subjectId, description: "Was rude to me on a visit" };
    const answer = await fetch("/v1/complaints", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
      body: JSON.stringify(report),
    });
    return (await answer.json()).number as number;
  }, about);

  await colleague.goto(`/en/staff/complaints/${number}`);
  await expect(colleague.getByText("Was rude to me on a visit")).toBeVisible();
  await own.goto(`/en/staff/complaints/${number}`);
  await expect(own.getByText(/colleague/)).toBeVisible();
  await expect(own.getByText("Was rude to me on a visit")).toHaveCount(0);
  await own.goto("/en/staff/complaints");
  await expect(own.locator("h1")).toBeVisible();
  await expect(own.locator("[aria-busy=true]")).toHaveCount(0);
  await expect(own.locator(`a[href$="/complaints/${number}"]`)).toHaveCount(0);
  for (const page of [buyer, own, colleague]) await page.context().close();
});
