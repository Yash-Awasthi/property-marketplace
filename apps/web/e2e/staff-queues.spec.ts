import { expect, type Locator, type Page, test } from "@playwright/test";
import { AT, answers, id, inTurn, refusal } from "./answers";
import { asksItself, stateOf } from "./people";

test.use(asksItself);

// One case of each queue is answered here. What counts is what the reviewer reads and what a press sends.

const CASE = { caseId: id(50), id: id(1), since: AT, claimedBy: null };
const WHY = "It matches the paper.";
/** Two places a kilometre apart in Raipur. */
const PIN = { latitude: 21.25, longitude: 81.63 };
const NEAR = { latitude: 21.259, longitude: 81.63 };
const ring = (at: typeof PIN) => {
  const [x, y] = [at.longitude, at.latitude];
  return [
    [x, y],
    [x + 0.001, y],
    [x + 0.001, y + 0.001],
    [x, y + 0.001],
  ];
};
const polygon = (at: typeof PIN) => ({ coordinates: [[...ring(at), ring(at)[0]]] });

interface Case {
  queue: string;
  row: object;
  /** Other answers the row asks for. */
  more?: Record<string, unknown>;
  reads: string[];
  /** Done before the decision. */
  first?: (row: Locator, page: Page) => Promise<unknown>;
  reason?: string;
  press: string;
  sends: [string, object];
}

const REVIEWER: Case[] = [
  {
    queue: "signals",
    row: {
      kind: "price_jump",
      name: "Ravi",
      accountId: id(3),
      score: 70,
      details: { pricePaise: 500_000_000, fromPaise: 100_000_000, reasons: ["device", "text"] },
    },
    reads: [
      "Large step of an approved price",
      "₹50 lakh",
      "₹10 lakh",
      "the same device and network",
      "the same text on other properties",
    ],
    reason: "What you found",
    press: "The signal was wrong",
    sends: [`POST /staff/signals/${id(1)}/decision`, { wrong: true, reason: WHY }],
  },
  {
    queue: "matches",
    row: {
      score: 0.876,
      signals: { metres: 12, overlaps: true },
      property: {
        ...PIN,
        id: id(3),
        type: "plot",
        typedAddress: "Plot 1",
        areaSqft: 1200,
        keys: ["khasra|x|44/2|Tatibandh"],
        photos: [],
        boundaryGeojson: polygon(PIN),
      },
      candidate: { ...NEAR, id: id(4), type: "plot", typedAddress: "Plot 2", areaSqft: 1250, keys: [], photos: [null] },
    },
    reads: ["Likeness 88%, 12 m, the land overlaps", "Plot 1", "44/2 Tatibandh", "Plot 2"],
    first: async (row, page) => {
      await row.getByRole("button", { name: "Show both on the map" }).click();
      await expect(page.getByRole("application", { name: "Both places" })).toBeVisible();
    },
    press: "Same: ask a second person",
    sends: [`POST /staff/matches/${id(1)}/decision`, { same: true, reason: WHY }],
  },
  {
    queue: "place-reviews",
    row: {
      localityId: id(3),
      nameEn: "Shankar Nagar",
      nameHi: null,
      author: "Asha",
      body: "Quiet at night, water twice a day.",
      lived: "now",
      livedYears: 3,
      knownBy: null,
      ratings: {},
    },
    reads: ["Shankar Nagar", "Asha", "Quiet at night, water twice a day."],
    first: async (row, page) => {
      await row.getByText("Decide about this review").click();
      await row.getByText("Hide it", { exact: true }).click();
      await expect(row.getByRole("button", { name: "Confirm" })).toBeDisabled();
      await row.getByLabel("Reason", { exact: true }).selectOption({ label: "Shows private details" });
      // The person's own words are shown before anything is sent.
      await expect(page.getByText("Your review of a place is hidden. Open it to see why.")).toBeVisible();
      await row.getByLabel("Note for staff (optional)").fill("  A phone number  ");
    },
    reason: "",
    press: "Confirm",
    sends: [
      `POST /staff/place-reviews/${id(1)}/action`,
      { action: "hide", reason: "private_details", note: "A phone number" },
    ],
  },
  {
    queue: "offers",
    row: {
      ...PIN,
      kind: "location",
      reason: "far_from_place",
      mark: "m1",
      offerId: id(9),
      type: "home",
      areaSqft: 900,
      typedAddress: "House 5",
      seller: "Ravi",
      description: "Three rooms",
      ownership: { loan: "no" },
      details: { identity: { khasra: "12/3" } },
      hint: { metres: 640, askedAt: AT },
    },
    reads: ["The pin is outside the chosen place", "House 5", "12/3", "640 m from the pin", "Only a hint."],
    first: async (row, page) => {
      await row.getByRole("button", { name: "Show the map" }).click();
      await expect(page.getByRole("application", { name: "House 5" })).toBeVisible();
    },
    press: "Do not pass",
    sends: [`POST /staff/offers/${id(9)}/decision`, { result: "failed", check: "location", mark: "m1", reason: WHY }],
  },
  {
    queue: "held-messages",
    row: { state: "held", body: "Call 98260\n12345", name: "Ravi", accountId: id(3), reason: "contact", confirmed: 2 },
    reads: ["Message kept back", "Call 98260", "it holds a phone number"],
    press: "Keep it back",
    sends: [`POST /staff/held-messages/${id(1)}/decision`, { release: false, reason: WHY }],
  },
  {
    queue: "held-messages",
    row: { state: "sample", body: "Khasra 44/2", name: "Ravi", accountId: id(3), reason: "contact", confirmed: 0 },
    reads: ["Was this message fine?", "Khasra 44/2"],
    press: "It was fine",
    sends: [`POST /staff/held-messages/${id(1)}/decision`, { release: true, reason: WHY }],
  },
  {
    queue: "corrections",
    row: {
      ...PIN,
      typedAddress: "Plot 7",
      reason: "The size is wrong",
      areaSqft: 1200,
      details: { facing: "north" },
      boundaryGeojson: polygon(PIN),
      proposed: { areaSqft: 1500, boundary: ring(NEAR), details: { facing: "east", water: "well" } },
    },
    reads: ["The size is wrong", "1200 → 1500", "4 corners → 4 corners", "not given → "],
    first: async (row, page) => {
      await row.getByRole("button", { name: "Show the boundary now" }).click();
      await expect(page.getByRole("application", { name: "Boundary now" })).toBeVisible();
      await row.getByRole("button", { name: "Show the proposed boundary" }).click();
      await expect(page.getByRole("application", { name: "Proposed boundary" })).toBeVisible();
      await expect(page.getByRole("application", { name: "Boundary now" })).toHaveCount(0);
    },
    press: "Pass",
    sends: [`POST /staff/corrections/${id(1)}/decision`, { result: "passed", reason: WHY }],
  },
  {
    queue: "care",
    row: { number: 71, subject: "Where is my page?", name: "Asha", topic: "other", kind: "question", callAt: null },
    more: {
      [`GET /staff/care/${id(1)}`]: {
        messages: [
          { id: id(5), body: "I cannot find it", fromStaff: false },
          { id: id(6), body: "Which one?", fromStaff: true },
        ],
      },
    },
    reads: ["71, Where is my page?", "Asha: I cannot find it", "We: Which one?"],
    reason: "Your answer. The person reads it.",
    press: "Answer and close",
    sends: [`POST /staff/care/${id(1)}/answer`, { close: true, body: WHY }],
  },
  {
    queue: "care",
    row: { number: 72, subject: "He asked for a code", name: "Asha", topic: "other", kind: "question", callAt: null },
    more: { [`GET /staff/care/${id(1)}`]: { messages: [] } },
    reads: ["72, He asked for a code"],
    first: async (row) => {
      await row.getByText("This is a complaint about somebody").click();
      await row.getByLabel("Kind of report").selectOption("harassment");
    },
    press: "Move it to the reports",
    sends: [`POST /staff/care/${id(1)}/report`, { category: "harassment", reason: WHY }],
  },
  {
    queue: "registrations",
    row: { kind: "rera_agent", reference: "CG-A-1", name: "Ravi", office: "Sagar Homes", expiresAt: AT },
    reads: ["CG-A-1", "Sagar Homes", "Look the number up in the register of the state."],
    press: "No longer: withdraw it",
    sends: [`POST /staff/registrations/${id(1)}/decision`, { result: "failed", reason: WHY }],
  },
  {
    queue: "identity-samples",
    row: { name: "Ravi", supplierReference: "S-77" },
    reads: ["Passed without a person", "S-77"],
    press: "The pass holds",
    sends: [`POST /staff/identity-samples/${id(1)}/decision`, { result: "passed", reason: WHY }],
  },
  {
    queue: "verifications",
    row: {
      kind: "identity",
      name: "Ravi",
      reference: null,
      level: "risky",
      why: "shared_reference,name_far,not_a_code",
      register: { found: true, holder: "R. Kumar", validTo: AT, lookedAt: AT },
      firstBy: id(77),
      documentId: null,
    },
    reads: [
      "Risky: two people decide",
      "The same identity is on another account",
      "The name on the card is very different",
      "R. Kumar",
      "One person passed it. Yours is the second look.",
    ],
    press: "Do not pass",
    sends: [`POST /staff/verifications/${id(1)}/decision`, { result: "failed", reason: WHY }],
  },
  {
    queue: "texts",
    row: { offerId: id(9), typedAddress: "House 5", seller: "Ravi", description: "Old", waitingDescription: "New one" },
    reads: ["New description", "Old", "New one"],
    press: "Pass",
    sends: [`POST /staff/offers/${id(9)}/text`, { result: "passed", text: "New one", reason: WHY }],
  },
  {
    queue: "approvals",
    row: {
      action: "property.merge",
      requester: "Colleague",
      requestedBy: id(77),
      reason: "Same khasra",
      subjectType: "property",
      subjectId: id(3),
    },
    reads: ["Join two properties", "Colleague", "Same khasra"],
    reason: "",
    press: "Refuse",
    sends: [`POST /staff/approvals/${id(1)}`, { decision: "refused" }],
  },
];

const queuePath = (queue: string) => `/staff/queues/${queue}`;
const waiting = (...names: string[]) => ({
  "GET /staff/queues": { items: names.map((name) => ({ name, waiting: 1 })) },
});
const pageOf = (...rows: object[]) => ({ items: rows.map((row) => ({ ...CASE, ...row })), next: null });

test.describe("a reviewer", () => {
  test.use({ storageState: stateOf("reviewer") });

  for (const [index, { queue, row, more, reads, first, reason = "Reason", press, sends }] of REVIEWER.entries()) {
    test(`decides a case of ${queue}, ${index}: ${press}`, async ({ page }) => {
      const sent = await answers(page, {
        ...waiting(queue),
        [`GET ${queuePath(queue)}`]: inTurn(pageOf(row), pageOf()),
        ...more,
        [sends[0]]: {},
      });
      await page.goto(`/en${"/staff/"}${queue}`);
      const item = page.locator("fieldset").first();
      for (const text of reads) await expect(item).toContainText(text);
      await first?.(item, page);
      const button = item.getByRole("button", { name: press, exact: true });
      if (reason) {
        // Every decision stands in the log with its reason, so none goes without one.
        await expect(button).toBeDisabled();
        const box = page
          .locator("div")
          .filter({ has: page.getByLabel(reason, { exact: true }) })
          .filter({ has: page.getByRole("button", { name: press, exact: true }) })
          .last();
        const field = box.getByLabel(reason, { exact: true });
        await field.fill("abcd");
        await expect(button).toBeDisabled();
        await field.fill(` ${WHY} `);
      }
      await button.click();
      await expect(page.getByText("Nothing is waiting here.")).toBeVisible();
      expect(sent).toEqual([sends]);
    });
  }

  test("a case a colleague holds can be read and not decided", async ({ page }) => {
    const held = { claimedBy: id(77), claimedByName: "Meena", claimedUntil: AT };
    const row = { state: "held", body: "Khasra 44/2", name: "Ravi", accountId: id(3), reason: "contact", ...held };
    await answers(page, { ...waiting("held-messages"), [`GET ${queuePath("held-messages")}`]: pageOf(row) });
    await page.goto("/en/staff/held-messages");
    await expect(page.getByText("Khasra 44/2")).toBeVisible();
    await expect(page.getByText(/Meena is working on this until/)).toBeVisible();
    await expect(page.getByLabel("Reason", { exact: true })).toBeDisabled();
    // Only an administrator takes a case away from a colleague.
    await expect(page.getByRole("button", { name: "Take it over" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Take this case" })).toHaveCount(0);
  });

  test("a case is taken and given back", async ({ page }) => {
    const me = await (await page.request.get("/v1/me")).json();
    const free = { name: "Ravi", supplierReference: "S-77" };
    const claim = `${queuePath("identity-samples")}/${CASE.caseId}/claim`;
    const sent = await answers(page, {
      ...waiting("identity-samples"),
      [`GET ${queuePath("identity-samples")}`]: inTurn(
        pageOf(free),
        pageOf({ ...free, claimedBy: me.id, claimedUntil: AT }),
        pageOf(free),
      ),
      [`POST ${claim}`]: {},
      [`DELETE ${claim}`]: null,
    });
    await page.goto("/en/staff/identity-samples");
    await page.getByRole("button", { name: "Take this case" }).click();
    await expect(page.getByText(/You have this case until/)).toBeVisible();
    await page.getByRole("button", { name: "Give it back" }).click();
    await expect(page.getByRole("button", { name: "Take this case" })).toBeVisible();
    expect(sent.map(([name]) => name)).toEqual([`POST ${claim}`, `DELETE ${claim}`]);
  });

  test("a paper that was replaced meanwhile is shown anew, and the decision is not taken", async ({ page }) => {
    const row = { name: "Ravi", supplierReference: "S-77" };
    const path = `/staff/identity-samples/${id(1)}/decision`;
    await answers(page, {
      ...waiting("identity-samples"),
      [`GET ${queuePath("identity-samples")}`]: inTurn(pageOf(row), pageOf({ ...row, supplierReference: "S-78" })),
      [`POST ${path}`]: refusal(409, "PAPER_CHANGED"),
    });
    await page.goto("/en/staff/identity-samples");
    await page.getByLabel("Reason", { exact: true }).fill(WHY);
    await page.getByRole("button", { name: "The pass holds" }).click();
    await expect(page.getByText("A paper was replaced while you had it open.")).toBeVisible();
    await expect(page.getByText("S-78")).toBeVisible();
  });

  test("one's own request and one for an administrator are not decided by a reviewer", async ({ page }) => {
    const me = await (await page.request.get("/v1/me")).json();
    const row = { requester: "Somebody", reason: "Two reports", subjectType: "account", subjectId: id(3) };
    await answers(page, {
      ...waiting("approvals"),
      [`GET ${queuePath("approvals")}`]: pageOf(
        { ...row, caseId: id(51), action: "property.unmerge", requestedBy: me.id },
        { ...row, caseId: id(52), action: "account.suspend", requestedBy: id(77) },
      ),
    });
    await page.goto("/en/staff/approvals");
    await expect(page.getByText("You asked for this, so somebody else must approve.")).toBeVisible();
    await expect(page.getByText("An administrator decides this.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  });

  test("the number of a caller is shown only to the one who has the case, and on request", async ({ page }) => {
    const me = await (await page.request.get("/v1/me")).json();
    const row = { number: 73, subject: "Call me", name: "Asha", topic: "other", kind: "call", callAt: AT };
    const number = `/staff/care/${id(1)}/number`;
    const called = `/staff/care/${id(1)}/called`;
    const sent = await answers(page, {
      ...waiting("care"),
      [`GET ${queuePath("care")}`]: inTurn(
        pageOf(row),
        pageOf({ ...row, claimedBy: me.id, claimedUntil: AT }),
        pageOf(),
      ),
      [`POST ${queuePath("care")}/${CASE.caseId}/claim`]: {},
      [`POST ${number}`]: { phone: "+919222222222" },
      [`POST ${called}`]: {},
    });
    await page.goto("/en/staff/care");
    await expect(page.getByText("Take this case to see the number.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Show the number" })).toHaveCount(0);
    await page.getByRole("button", { name: "Take this case" }).click();
    await expect(page.getByText("Each look is recorded.")).toBeVisible();
    await expect(page.getByText("+919222222222")).toHaveCount(0);
    await page.getByRole("button", { name: "Show the number" }).click();
    await expect(page.getByRole("link", { name: "+919222222222" })).toHaveAttribute("href", "tel:+919222222222");
    await page.getByLabel("What was said, for staff").fill("Nobody picked up");
    await page.getByRole("button", { name: "No answer" }).click();
    await expect(page.getByText("Nothing is waiting here.")).toBeVisible();
    expect(sent.at(-1)).toEqual([`POST ${called}`, { reached: false, reason: "Nobody picked up" }]);
  });

  test("a listing that is another property gets its own by a second person", async ({ page }) => {
    const path = `/staff/offers/${id(9)}/own-property`;
    const row = {
      ...PIN,
      typedAddress: "Plot 7",
      reason: "Another pin",
      proposed: { apart: { metres: 900, offerId: id(9) } },
    };
    const sent = await answers(page, {
      ...waiting("corrections"),
      [`GET ${queuePath("corrections")}`]: pageOf(row),
      [`POST ${path}`]: { approvalId: id(8) },
    });
    await page.goto("/en/staff/corrections");
    await expect(page.getByText("900 m away")).toBeVisible();
    const box = page.locator("details", { hasText: "It is another property" });
    await box.locator("summary").click();
    await box.getByLabel("Reason", { exact: true }).fill(WHY);
    await box.getByRole("button", { name: "Give it its own property" }).click();
    await expect(page.getByText("A second person has to approve it.")).toBeVisible();
    expect(sent).toEqual([[`POST ${path}`, { reason: WHY }]]);
  });

  test("an appeal says when the decision could not be put back", async ({ page }) => {
    const row = { number: 9, category: "other", outcome: "upheld", reason: "It was mine", firstReviewer: id(77) };
    const path = "/staff/complaints/9/appeal-decision";
    const reply = { [`POST ${path}`]: { undone: false } };
    const about = async (aboutDecision: string) => {
      await page.unrouteAll();
      const rows = inTurn(pageOf({ ...row, aboutDecision }), pageOf());
      return answers(page, { ...waiting("appeals"), [`GET ${queuePath("appeals")}`]: rows, ...reply });
    };
    const change = async () => {
      await page.goto("/en/staff/appeals");
      await page.getByLabel("Reason", { exact: true }).fill(WHY);
      await page.getByRole("button", { name: "Change it" }).click();
      await expect(page.getByText("Nothing is waiting here.")).toBeVisible();
    };
    const sent = await about("offer.remove");
    await change();
    await expect(page.getByText(/It could not be put back/)).toBeVisible();
    expect(sent).toEqual([[`POST ${path}`, { outcome: "changed", reason: WHY }]]);
    // A removed file is gone in any case, which the row says before the decision.
    await about("media.remove");
    await page.goto("/en/staff/appeals");
    await expect(page.getByText("The file is already gone.")).toBeVisible();
  });

  test("the first reviewer does not decide the appeal", async ({ page }) => {
    const me = await (await page.request.get("/v1/me")).json();
    const row = { number: 9, category: "other", outcome: "upheld", reason: "It was mine", firstReviewer: me.id };
    await answers(page, { ...waiting("appeals"), [`GET ${queuePath("appeals")}`]: pageOf(row) });
    await page.goto("/en/staff/appeals");
    await expect(page.getByText("You made the first decision, so somebody else must decide.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Keep the decision" })).toHaveCount(0);
  });

  test("a report is answered, decided with the others like it, and given the usual time", async ({ page }) => {
    const other = { number: 8, category: "fraud", description: "Same here", resolveBy: AT };
    const report = {
      number: 7,
      category: "fraud",
      createdAt: AT,
      acknowledgeBy: AT,
      resolveBy: AT,
      resolvedAt: null,
      outcome: null,
      otherReports: 1,
      subjectType: "account",
      subjectId: id(3),
      conversationId: null,
      description: "Asked for a code",
      desk: "urgent",
      replies: [{ id: id(6), body: "We are looking", createdAt: AT }],
      files: [],
      group: [other],
    };
    const sent = await answers(page, {
      ...waiting("complaints"),
      "GET /staff/complaints/7": report,
      "POST /staff/complaints/7/reply": {},
      "POST /staff/complaints/7/lower": {},
      "POST /staff/complaints/7/decision": {},
    });
    await page.goto("/en/staff/complaints/7");
    await expect(page.getByText("We are looking")).toBeVisible();
    await expect(page.getByRole("link", { name: "Person" })).toHaveAttribute("href", `/en/seller/${id(3)}`);
    await page.getByText("1 more open report about the same thing").click();
    await expect(page.getByText("Same here")).toBeVisible();

    await page.getByLabel("The reporter reads this").fill("Thank you, we look at it.");
    await page.getByRole("button", { name: "Send the answer" }).click();
    await expect(page.getByLabel("The reporter reads this")).toHaveValue("");

    await page.getByText("This is not urgent").click();
    await page.getByLabel("Why the usual time is enough").fill("No money was asked for");
    await page.getByRole("button", { name: "Give it the usual time" }).click();
    await expect(page.getByLabel("Why the usual time is enough")).toHaveValue("");

    await page.getByLabel("Decide the other open reports of this kind").check();
    await page.getByLabel("Reason", { exact: true }).fill(WHY);
    await page.getByRole("button", { name: "The report is right", exact: true }).click();
    await expect.poll(() => sent.length).toBe(3);
    expect(sent).toEqual([
      ["POST /staff/complaints/7/reply", { body: "Thank you, we look at it." }],
      ["POST /staff/complaints/7/lower", { withGroup: false, reason: "No money was asked for" }],
      ["POST /staff/complaints/7/decision", { outcome: "upheld", withGroup: true, reason: WHY }],
    ]);
  });

  test("files that wait are accepted without a reason and refused only with one", async ({ page }) => {
    const file = (n: number, kind: string, name: string, more = {}) => ({
      id: id(n),
      offerId: id(9),
      kind,
      screening: "passed",
      hostedUrl: null,
      label: null,
      createdAt: AT,
      files: [`/nowhere/${name}`],
      ...more,
    });
    const all = [
      file(1, "photo", "a.webp", { screening: "doubtful" }),
      file(2, "video", "b.mp4"),
      file(3, "scan_3d", "c.splat"),
      file(4, "model_3d", "d.glb"),
      file(5, "hosted_tour", "", { files: [], hostedUrl: "https://tour.example/x" }),
    ];
    const sent = await answers(page, {
      "GET /staff/pictures": inTurn({ items: all }, { items: all.slice(1) }, { items: [] }),
      [`POST /staff/media/${id(1)}/look`]: {},
      [`POST /staff/media/${id(2)}/look`]: {},
    });
    await page.goto("/en/staff/pictures");
    const rows = page.locator("li").filter({ has: page.getByRole("button", { name: "Accept", exact: true }) });
    await expect(rows).toHaveCount(5);
    await expect(rows.nth(0)).toContainText("The automatic check was not sure.");
    await expect(rows.nth(1).locator("video")).toHaveCount(1);
    await expect(rows.nth(3).getByRole("link", { name: "Download the model" })).toBeVisible();
    await expect(rows.nth(4).getByRole("link", { name: "Open the tour" })).toHaveAttribute(
      "href",
      "https://tour.example/x",
    );
    // A scan of 30 MB is fetched only when it is asked for, and a broken one says so.
    await rows.nth(2).getByRole("button", { name: "Open the scan" }).click();
    await expect(rows.nth(2).getByRole("alert")).toHaveText("This device cannot show the scan.");

    await rows.nth(0).getByRole("button", { name: "Accept", exact: true }).click();
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(0).getByRole("button", { name: "Do not accept" })).toBeDisabled();
    await rows.nth(0).getByLabel("Why it is not accepted (only to refuse)").fill("Shows a phone number");
    await rows.nth(0).getByRole("button", { name: "Do not accept" }).click();
    await expect(page.getByText("Nothing is waiting here.")).toBeVisible();
    expect(sent).toEqual([
      [`POST /staff/media/${id(1)}/look`, { result: "passed" }],
      [`POST /staff/media/${id(2)}/look`, { result: "failed", reason: "Shows a phone number" }],
    ]);
  });

  test("two different answers about a visit are decided", async ({ page }) => {
    const visit = { id: id(1), startsAt: AT, buyer: { name: "Asha" }, seller: { name: "Ravi" } };
    const path = `/staff/visits/${id(1)}/decision`;
    const sent = await answers(page, {
      "GET /staff/visits": inTurn({ items: [{ ...visit, buyerSaid: "no", sellerSaid: "yes" }] }, { items: [] }),
      [`POST ${path}`]: {},
    });
    await page.goto("/en/staff/disputed");
    await expect(page.getByText("Buyer: Asha")).toBeVisible();
    await expect(page.getByText("Says it did not")).toBeVisible();
    await expect(page.getByText("Says it took place")).toBeVisible();
    await page.getByLabel("Reason", { exact: true }).fill(WHY);
    await page.getByRole("button", { name: "It was missed" }).click();
    await expect(page.getByText("Nothing is waiting here.")).toBeVisible();
    expect(sent).toEqual([[`POST ${path}`, { result: "no_show", reason: WHY }]]);
  });
});

test.describe("a visit on the spot", () => {
  test.use({ storageState: stateOf("reviewer"), geolocation: PIN, permissions: ["geolocation"] });
  const row = {
    ...PIN,
    typedAddress: "Plot 7",
    scheduledAt: AT,
    acceptedAt: AT,
    due: AT,
    waitsForSecond: null,
  };
  const complete = `/staff/site-visits/${id(1)}/complete`;

  test("the position of the phone goes with the result", async ({ page }) => {
    const sent = await answers(page, {
      ...waiting("site-visits"),
      [`GET ${queuePath("site-visits")}`]: inTurn(pageOf(row), pageOf()),
      [`POST ${complete}`]: {},
    });
    await page.goto("/en/staff/site-visits");
    await expect(page.getByRole("link", { name: "Way there" })).toHaveAttribute("href", /destination=21\.25000,81\.63/);
    await page.getByLabel("What you saw").fill(WHY);
    // Without a place there is no proof that anybody was there.
    await expect(page.getByRole("button", { name: "Pass", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "I am here: use my position" }).click();
    await expect(page.getByText(/Position read, accurate to/)).toBeVisible();
    await page.getByRole("button", { name: "Pass", exact: true }).click();
    await expect(page.getByText("Nothing is waiting here.")).toBeVisible();
    expect(sent).toEqual([
      [`POST ${complete}`, { result: "passed", reason: WHY, position: { ...PIN, accuracyM: expect.any(Number) } }],
    ]);
  });

  test("a position typed by hand says so, and the case is free for the second person", async ({ page }) => {
    const claim = `${queuePath("site-visits")}/${id(1)}/claim`;
    const sent = await answers(page, {
      ...waiting("site-visits"),
      [`GET ${queuePath("site-visits")}`]: inTurn(pageOf(row), pageOf()),
      [`POST ${complete}`]: { secondPerson: true },
      [`DELETE ${claim}`]: null,
    });
    await page.goto("/en/staff/site-visits");
    await page.getByLabel("Latitude").fill("21.25");
    await page.getByLabel("Longitude").fill("81.63");
    await expect(page.getByText("A position typed by hand is confirmed by a second reviewer.")).toBeVisible();
    await page.getByLabel("What you saw").fill(WHY);
    await page.getByRole("button", { name: "Pass", exact: true }).click();
    await expect(page.getByText("A second reviewer must now confirm the place.")).toBeVisible();
    expect(sent).toEqual([
      [`POST ${complete}`, { result: "passed", reason: WHY, position: { ...PIN, typed: true } }],
      [`DELETE ${claim}`, null],
    ]);
  });

  test("the second person sees what was typed and decides about the place only", async ({ page }) => {
    const confirm = `/staff/site-visits/${id(1)}/confirm`;
    const sent = await answers(page, {
      ...waiting("site-visits"),
      [`GET ${queuePath("site-visits")}`]: inTurn(pageOf({ ...row, waitsForSecond: id(77) }), pageOf()),
      [`GET /staff/site-visits/${id(1)}/waiting`]: {
        waiting: { result: "passed", reason: "A house stands there", position: PIN },
      },
      [`POST ${confirm}`]: {},
    });
    await page.goto("/en/staff/site-visits");
    await expect(page.getByText("A house stands there")).toBeVisible();
    await expect(page.getByText("21.25, 81.63")).toBeVisible();
    await page.getByLabel("Reason", { exact: true }).fill(WHY);
    await page.getByRole("button", { name: "The place is not right" }).click();
    await expect(page.getByText("Nothing is waiting here.")).toBeVisible();
    expect(sent).toEqual([[`POST ${confirm}`, { decision: "refused", reason: WHY }]]);
  });
});

test.describe("an administrator", () => {
  test.use({ storageState: stateOf("admin") });

  test("a case is taken over from a colleague", async ({ page }) => {
    const held = {
      name: "Ravi",
      supplierReference: "S-77",
      claimedBy: id(77),
      claimedByName: "Meena",
      claimedUntil: AT,
    };
    const claim = `POST ${queuePath("identity-samples")}/${CASE.caseId}/claim`;
    const sent = await answers(page, {
      ...waiting("identity-samples"),
      [`GET ${queuePath("identity-samples")}`]: pageOf(held),
      [claim]: {},
    });
    await page.goto("/en/staff/identity-samples");
    await page.getByRole("button", { name: "Take it over" }).click();
    await expect.poll(() => sent).toEqual([[claim, { takeOver: true }]]);
  });

  test("the numbers of the months, with a dash where too few people were counted", async ({ page }) => {
    const one = (month: string, figure: string, value: number, city = "", type = "") => ({
      month,
      figure,
      city,
      type,
      value,
    });
    const items = [
      one("2026-02", "offers", 1234, "", ""),
      one("2026-01", "offers", 20, "", ""),
      one("2026-02", "refunded_rupees", 150000.55, "", ""),
      one("2026-02", "offers", 7, "Raipur", ""),
      one("2026-02", "contacts", 9, "", "plot"),
    ];
    await answers(page, { "GET /staff/figures": inTurn({ items, least: 20 }, { items: [], least: 20 }) });
    await page.goto("/en/staff/numbers");
    const row = (name: string) => page.getByRole("row", { name: new RegExp(`^${name}`) }).getByRole("cell");
    await expect(row("Listings published")).toHaveText(["1,234", "20"]);
    await expect(row("Refunded, ₹")).toHaveText(["1,50,000.6", "–"]);
    await page.getByLabel("For").selectOption({ label: "Raipur" });
    await expect(row("Listings published")).toHaveText(["7", "–"]);
    await page.reload();
    await expect(page.getByText("No month has enough people yet.")).toBeVisible();
  });

  test("the look at the signals counts how often they were wrong", async ({ page }) => {
    const review = {
      kinds: [{ kind: "odd_price", raised: 10, decided: 4, wrong: 1 }],
      reasons: [{ reason: "device", decided: 0, wrong: 0 }],
      groups: [{ grouping: "role", name: "broker", accounts: 8, hit: 2, wrong: 1 }],
      last: null,
      due: true,
    };
    const last = { recordedAt: AT, reason: "Fine" };
    const sent = await answers(page, {
      "GET /staff/signals/review": inTurn(review, { ...review, due: false, last }),
      "POST /staff/signals/review": {},
    });
    await page.goto("/en/staff/signal-review");
    await expect(page.getByRole("alert")).toContainText("A look is due");
    const cells = (name: string) => page.getByRole("row", { name: new RegExp(`^${name}`) }).getByRole("cell");
    await expect(cells("Price far from the usual one")).toHaveText(["10", "4", "25%"]);
    await expect(cells("the same device and network")).toHaveText(["0", "–"]);
    await expect(cells("Brokers")).toHaveText(["8", "25%", "13%"]);
    await page.getByLabel("What you found and what will change").fill("Nothing to change");
    await page.getByRole("button", { name: "Looked at" }).click();
    await expect(page.getByText("Last looked at 15 Jan 2026")).toBeVisible();
    expect(sent).toEqual([["POST /staff/signals/review", { reason: "Nothing to change" }]]);
  });

  test("money that went wrong is sent again and explained", async ({ page }) => {
    const refund = {
      id: id(1),
      status: "failed",
      amountPaise: 1_050_000,
      reason: "Cancelled",
      lastError: "BAD_ACCOUNT",
      tries: 3,
      dueAt: AT,
      accountId: id(3),
    };
    const late = { ...refund, id: id(2), status: "pending", lastError: null };
    const gone = {
      id: id(5),
      day: "2026-01-14",
      reference: "pay_1",
      kind: "missing_there",
      oursPaise: 10_000,
      theirsPaise: null,
    };
    const sent = await answers(page, {
      "GET /staff/money": inTurn(
        { refunds: [refund, late], differences: [gone] },
        { refunds: [], differences: [gone] },
        { refunds: [], differences: [] },
      ),
      [`POST /staff/refunds/${id(1)}/again`]: {},
      [`POST /staff/payment-differences/${id(5)}/explain`]: {},
    });
    await page.goto("/en/staff/money");
    await expect(page.getByText("₹10,500")).toHaveCount(2);
    await expect(page.getByText("The company said: BAD_ACCOUNT (3)")).toBeVisible();
    await expect(page.getByText("We have it, the company does not")).toBeVisible();
    await expect(page.getByText("Ours ₹100, theirs –")).toBeVisible();
    // One that only waits for the bank is not sent a second time.
    await expect(page.getByRole("button", { name: "Send it again" })).toHaveCount(1);
    await page.getByLabel("Reason", { exact: true }).first().fill("The account was corrected");
    await page.getByRole("button", { name: "Send it again" }).click();
    await expect(page.getByRole("button", { name: "Send it again" })).toHaveCount(0);
    await page.getByLabel("Reason", { exact: true }).fill("A test payment");
    await page.getByRole("button", { name: "Explained" }).click();
    await expect(page.getByText("None.")).toHaveCount(2);
    expect(sent).toEqual([
      [`POST /staff/refunds/${id(1)}/again`, { reason: "The account was corrected" }],
      [`POST /staff/payment-differences/${id(5)}/explain`, { reason: "A test payment" }],
    ]);
  });
});
