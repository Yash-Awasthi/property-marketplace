import { expect, type Page, test } from "@playwright/test";
import { AT, answers, id, inTurn, refusal } from "./answers";
import { asksItself, stateOf } from "./people";

test.use({ ...asksItself, storageState: stateOf("admin") });

const WHY = "As the letter says";

const order = {
  id: id(1),
  number: 14,
  kind: "court",
  authority: "High Court",
  reference: "WP 77/2026",
  demand: "Take the listing down",
  subjectType: "offer",
  subjectId: id(9),
  secret: false,
  receivedAt: AT,
  dueAt: AT,
  action: null,
  outcome: null,
  liftReference: null,
  liftedAt: null,
  holds: [],
};
const list = "GET /staff/orders?all=false";

const rowOf = (page: Page, text: string) => page.getByRole("main").getByRole("listitem").filter({ hasText: text });

test("an order about a listing is carried out, and one about a person cannot remove anything", async ({ page }) => {
  const person = { ...order, id: id(2), number: 15, authority: "Police", subjectType: "account", secret: true };
  const sent = await answers(page, {
    [list]: inTurn({ items: [order, person] }, { items: [person] }),
    [`POST /staff/orders/${id(1)}/decision`]: {},
  });
  await page.goto("/en/staff/orders");
  const about = rowOf(page, "15, Police");
  await expect(about).toContainText("Do not tell the person.");
  await expect(about.getByRole("button", { name: "Remove it" })).toHaveCount(0);
  await expect(about.getByRole("button", { name: "Records are kept" })).toBeVisible();
  const court = rowOf(page, "14, High Court");
  for (const text of ["Act by", "Court, WP 77/2026.", "Take the listing down", `Offer ${id(9)}`]) {
    await expect(court).toContainText(text);
  }
  await expect(court).not.toContainText("Do not tell");
  await court.getByLabel("What was done (recorded)").fill(WHY);
  await court.getByRole("button", { name: "Remove it" }).click();
  await expect(court).toHaveCount(0);
  expect(sent).toEqual([[`POST /staff/orders/${id(1)}/decision`, { action: "removed", outcome: WHY }]]);
});

test("a finished order is lifted by a newer one, and records are let go", async ({ page }) => {
  const done = {
    ...order,
    action: "removed",
    outcome: "Taken down the same hour",
    holds: [{ accountId: id(3), name: "Ravi" }],
  };
  const lifted = { ...done, id: id(2), number: 9, holds: [], liftedAt: AT, liftReference: "WP 80/2026" };
  const hold = `DELETE /staff/orders/${id(1)}/holds/${id(3)}`;
  const sent = await answers(page, {
    [list]: { items: [] },
    "GET /staff/orders?all=true": inTurn({ items: [done, lifted] }, { items: [{ ...done, holds: [] }, lifted] }),
    [`POST /staff/orders/${id(1)}/lift`]: {},
    [hold]: inTurn(refusal(409, "WRONG_STEP", "Another order still holds these."), null),
  });
  await page.goto("/en/staff/orders");
  await expect(page.getByText("No order is waiting.")).toBeVisible();
  await page.getByLabel("Show finished orders too").check();

  const old = rowOf(page, "9, High Court");
  await expect(old).toContainText(/Lifted by WP 80\/2026, Thu, 15 Jan,? 2026,? 3:30/);
  await expect(old.getByText("Lift this order")).toHaveCount(0);

  const row = rowOf(page, "14, High Court");
  await expect(row).toContainText("Removed");
  await expect(row).toContainText("Taken down the same hour");
  await expect(row.getByRole("button", { name: "Refuse" })).toHaveCount(0);
  await expect(row).toContainText("Records of Ravi are kept");
  await row.getByRole("button", { name: "End the hold" }).click();
  // A refusal is said, and the records are still shown as kept.
  await expect(row.getByText("Another order still holds these.")).toBeVisible();
  await expect(row).toContainText("Records of Ravi are kept");
  await row.getByText("Lift this order").click();
  const ask = row.getByRole("button", { name: "Ask to lift it" });
  await row.getByLabel("Reason", { exact: true }).fill(WHY);
  await expect(ask).toBeDisabled();
  await row.getByLabel("Number of the new order").fill("  WP 81/2026 ");
  await ask.click();
  await expect(row.getByText("Asked. An administrator has to approve it.")).toBeVisible();
  await row.getByRole("button", { name: "End the hold" }).click();
  await expect(row.getByRole("button", { name: "End the hold" })).toHaveCount(0);
  expect(sent).toEqual([
    [hold, null],
    [`POST /staff/orders/${id(1)}/lift`, { reference: "WP 81/2026", reason: WHY }],
    [hold, null],
  ]);
});

test("a file of places says what it would change, and is taken back later", async ({ page }) => {
  const counts = { added: 1, changed: 1, same: 40 };
  const file = {
    kind: "locality",
    createdAt: AT,
    requestedBy: id(77),
    appliedAt: null,
    refusedAt: null,
    undoneAt: null,
    counts,
  };
  const place = {
    code: "R-1",
    nameEn: "Raipur",
    nameHi: "रायपुर",
    aliases: ["Raypur"],
    pinCodes: ["492001"],
    radiusKm: 5,
  };
  const differences = {
    added: [{ code: "N-1", nameEn: "Naya Raipur" }, { nameEn: "Old Fort" }],
    changed: [{ id: id(5), before: place, after: { ...place, aliases: ["Raypur", "Raipoor"], radiusKm: 6 } }],
    similar: [{ line: 7, code: "N-2", nameEn: "Raipore", existing: "Raipur" }],
    codes: 3,
    clashes: [{ key: "khasra 48/1", propertyId: id(6), otherId: id(7) }],
  };
  const items = [
    { ...file, id: 1, fileName: "waiting.csv" },
    { ...file, id: 2, fileName: "added.csv", appliedAt: AT },
    { ...file, id: 3, fileName: "gone.csv", appliedAt: AT, undoneAt: AT },
    { ...file, id: 4, fileName: "refused.csv", refusedAt: AT },
  ];
  const sent = await answers(page, {
    "GET /staff/place-imports": { items },
    "GET /staff/place-imports/1": inTurn(refusal(500, "INTERNAL", "Something went wrong."), { differences }),
    "POST /staff/place-imports/2/undo": {},
    "POST /staff/place-imports/1": {},
  });
  await page.goto("/en/staff/places");
  await expect(rowOf(page, "gone.csv")).toContainText("Taken back");
  await expect(rowOf(page, "refused.csv")).toContainText("Refused");
  await expect(rowOf(page, "refused.csv").getByRole("button", { name: "Approve" })).toHaveCount(0);

  const row = rowOf(page, "waiting.csv").first();
  await expect(row).toContainText("1 new, 1 changed, 40 the same");
  const open = row.getByRole("button", { name: "List of differences" });
  await open.click();
  await expect(row.getByText("Something went wrong.")).toBeVisible();
  // Closed and opened, it asks again.
  await open.click();
  await expect(open).toHaveAttribute("aria-expanded", "false");
  await open.click();
  for (const text of [
    "Naya Raipur N-1",
    "Old Fort",
    "Other names: Raypur → Raypur, Raipoor",
    "Radius (km): 5 → 6",
    "Line 7: Raipore (N-2), like Raipur",
    "3 codes are replaced.",
  ]) {
    await expect(row).toContainText(text);
  }
  // What stays the same is not listed.
  await expect(row).not.toContainText("PIN codes:");
  await expect(row.getByRole("link", { name: "khasra 48/1" })).toHaveAttribute("href", `/en/staff/property/${id(6)}`);
  await expect(row.getByRole("link", { name: "and the other one" })).toHaveAttribute(
    "href",
    `/en/staff/property/${id(7)}`,
  );

  const added = rowOf(page, "added.csv");
  await added.getByText("Take these places back").click();
  await added.getByLabel("Reason", { exact: true }).fill(WHY);
  await added.getByRole("button", { name: "Take back" }).click();
  await expect.poll(() => sent).toEqual([["POST /staff/place-imports/2/undo", { reason: WHY }]]);
});

test("a wrong file of places names its lines", async ({ page }) => {
  await answers(page, {
    "GET /staff/place-imports": { items: [] },
    "POST /staff/place-imports": refusal(422, "FILE_WRONG", "The file has mistakes.", {
      lines: [{ line: 3, column: "latitude", message: "Not a number" }],
    }),
  });
  await page.goto("/en/staff/places");
  await page
    .getByLabel("CSV file")
    .setInputFiles({ name: "places.csv", mimeType: "text/csv", buffer: Buffer.from("code,kind\nx,city") });
  await page.getByLabel("Reason for the import").fill(WHY);
  await page.getByRole("button", { name: "Check the file" }).click();
  await expect(page.getByText("Line 3, latitude: Not a number")).toBeVisible();
});

test.describe("two more queues", () => {
  const CASE = { caseId: id(50), id: id(1), since: AT, claimedBy: null };
  const open = async (page: Page, queue: string, rows: object[], path: string) => {
    const sent = await answers(page, {
      "GET /staff/queues": { items: [{ name: queue, waiting: 1 }] },
      [`GET /staff/queues/${queue}`]: inTurn({ items: rows, next: null }, { items: [], next: null }),
      [path]: {},
    });
    await page.goto(`/en/staff/${queue}`);
    return sent;
  };

  test("what people say about the site is read and planned", async ({ page }) => {
    const path = `POST /staff/feedback/${id(1)}/decision`;
    const said = { ...CASE, rating: 2, body: "The map\nis slow", page: "/en/search", person: "Asha", accountId: id(3) };
    const silent = { ...CASE, caseId: id(51), id: id(2), rating: 5, body: "", page: null, person: null };
    const sent = await open(page, "feedback", [said, silent], path);
    const cases = page.locator("fieldset");
    await expect(cases.nth(1)).toContainText("5 of 5");
    await expect(cases.nth(1)).toContainText("No words.");
    await expect(cases.nth(1)).not.toContainText("Person");
    const first = cases.first();
    for (const text of ["2 of 5", "The map", "Asha", id(3)]) await expect(first).toContainText(text);
    await expect(first.getByRole("link", { name: "/en/search" })).toHaveAttribute("href", "/en/search");
    await first.getByLabel("Note", { exact: true }).fill(WHY);
    await first.getByRole("button", { name: "Planned" }).click();
    await expect(page.getByText("Nothing is waiting here.")).toBeVisible();
    expect(sent).toEqual([[path, { state: "planned", reason: WHY }]]);
  });

  test("a seller whose paid days end is called", async ({ page }) => {
    const path = `POST /staff/fee-calls/${id(1)}/called`;
    const row = {
      ...CASE,
      person: "Ravi",
      accountId: id(3),
      typedAddress: "Plot 7, Tatibandh",
      paidUntil: AT,
      sponsored: true,
    };
    const sent = await open(page, "fee-calls", [row], path);
    const first = page.locator("fieldset").first();
    for (const text of ["Ravi", "Plot 7, Tatibandh", "15 Jan 2026", "Sponsored"])
      await expect(first).toContainText(text);
    await first.getByLabel("What the seller said").fill("Pays on Monday");
    await first.getByRole("button", { name: "I called" }).click();
    await expect(page.getByText("Nothing is waiting here.")).toBeVisible();
    expect(sent).toEqual([[path, { reason: "Pays on Monday" }]]);
  });
});
