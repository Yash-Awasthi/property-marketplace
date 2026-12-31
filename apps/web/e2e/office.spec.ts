import { expect, type Page, test } from "@playwright/test";
import { AT, answers, id, inTurn, refusal } from "./answers";
import { asksItself, close, go, list, newPerson, noWorker, stateOf } from "./people";
import { query } from "./stack";

const RIGHTS = { mayList: false, mayChat: false, mayNumbers: false };

test.describe("an office, for real", () => {
  test.use(noWorker);

  /** As if a reviewer had passed their card. */
  const passCard = async (page: Page) => {
    const { id: account } = await (await page.request.get("/v1/me")).json();
    await query(
      `insert into verification (account_id, kind, provider, result, checked_at, expires_at)
       values ($1, 'identity', 'staff', 'passed', now(), now() + interval '1 year')`,
      [account],
    );
  };

  test("a listing goes from one colleague to another, and leaves with nobody", async ({ browser }) => {
    test.setTimeout(180_000);
    const [owner, member] = await Promise.all([
      newPerson(browser, "ब्रोकर", { slow: false }),
      newPerson(browser, "साथी", { slow: false }),
    ]);
    await go(owner.page, "/en/account/office");
    await owner.page.getByLabel("Name of the office").fill("Sagar Homes");
    await owner.page.getByRole("button", { name: "Open the office" }).click();
    // An office stands behind its listings, so its owner is known first.
    await expect(owner.page.getByText(/identity/i).last()).toBeVisible();
    await expect(owner.page.getByText("Sagar Homes, Broker")).toHaveCount(0);
    await Promise.all([passCard(owner.page), passCard(member.page)]);
    await owner.page.getByRole("button", { name: "Open the office" }).click();
    await expect(owner.page.getByText("Sagar Homes, Broker")).toBeVisible();

    await owner.page.getByLabel("Mobile number or email").fill(member.phone);
    await owner.page.getByRole("button", { name: "Send the invitation" }).click();
    await expect(owner.page.getByText("The invitation is saved.")).toBeVisible();

    await go(member.page, "/en/account/office");
    await expect(member.page.getByText(`${owner.name} invites you as: Member`)).toBeVisible();
    await member.page.getByRole("button", { name: "Join", exact: true }).click();
    await expect(member.page.getByText("Sagar Homes, Broker")).toBeVisible();
    // A member changes nobody's rights, their own neither, and invites nobody.
    await expect(member.page.getByRole("checkbox", { name: "Listings of the office" })).toBeDisabled();
    await expect(member.page.getByLabel("Mobile number or email")).toHaveCount(0);

    const { offerPath } = await list(owner.page, "house", "ब्रोकर");
    const offer = `/v1/offers/${offerPath.split("/").at(-1)}`;
    const mayOpen = async (page: Page) => (await page.request.get(offer)).status();
    expect(await mayOpen(member.page)).toBe(200);

    // A colleague works with the listings of the office until that right is taken away.
    const row = owner.page.locator("li").filter({ hasText: member.name });
    const right = row.getByRole("checkbox", { name: "Listings of the office" });
    await go(owner.page, "/en/account/office");
    await right.click();
    await expect(right).not.toBeChecked();
    expect(await mayOpen(member.page)).toBe(404);
    await go(owner.page, offerPath.replace("/hi/", "/en/"));
    await expect(owner.page.getByText(`${owner.name} is responsible for this listing`)).toBeVisible();
    await expect(owner.page.getByLabel("Hand over to")).toHaveCount(0);

    await go(owner.page, "/en/account/office");
    await right.click();
    await expect(right).toBeChecked();
    expect(await mayOpen(member.page)).toBe(200);

    await go(owner.page, offerPath.replace("/hi/", "/en/"));
    await owner.page.getByLabel("Hand over to").selectOption({ label: member.name });
    await owner.page.getByRole("button", { name: "Hand over", exact: true }).click();
    await expect(owner.page.getByText(`${member.name} is responsible for this listing`)).toBeVisible();

    await go(owner.page, "/en/account/office");
    await row.getByRole("button", { name: "Remove from the office" }).click();
    await expect(row.getByText("All listings and chats of the office go to a colleague.")).toBeVisible();
    await row.getByRole("button", { name: "Keep it" }).click();
    await row.getByRole("button", { name: "Remove from the office" }).click();
    await row.getByRole("button", { name: "Yes, end it" }).click();
    await expect(row).toHaveCount(0);

    // The listing stays with the office, and nothing of it opens for the one who left.
    expect(await mayOpen(member.page)).toBe(404);
    const { sellerId } = await (await owner.page.request.get(offer)).json();
    expect(sellerId).toBe((await (await owner.page.request.get("/v1/me")).json()).id);
    await go(member.page, "/en/account/office");
    await expect(member.page.getByRole("heading", { name: "Open an office" })).toBeVisible();
    await close(owner, member);
  });
});

test.describe("what an office shows", () => {
  test.use({ ...asksItself, storageState: stateOf("owner") });

  const member = (n: number, role: string, some: object = {}) => ({
    id: id(n),
    name: `Person ${n}`,
    role,
    joinedAt: AT,
    checked: true,
    ...RIGHTS,
    ...some,
  });
  const office = (role: string, some: object = {}) => ({
    office: { id: id(1), name: "Sagar Homes", kind: "broker", nameIsPublic: false },
    me: { id: id(10), role, ...RIGHTS },
    members: [member(10, role), member(11, "member", { offers: 4, checked: false }), member(12, "manager")],
    invites: [],
    registrations: [],
    ...some,
  });
  const row = (page: Page, n: number) => page.locator("li").filter({ hasText: `Person ${n}` });

  test("an invitation is refused, and the next one stays", async ({ page }) => {
    const invite = (n: number) => ({
      id: id(n),
      office: `Office ${n}`,
      role: "manager",
      invitedBy: "Meena",
      endsAt: AT,
      ...RIGHTS,
    });
    const sent = await answers(page, {
      "GET /office": { office: null },
      "GET /me/office-invites": inTurn({ items: [invite(1), invite(2)] }, { items: [invite(2)] }),
      [`POST /me/office-invites/${id(1)}`]: {},
    });
    await page.goto("/en/account/office");
    await expect(page.getByText("Meena invites you as: Manager")).toHaveCount(2);
    await page.getByRole("button", { name: "Refuse" }).first().click();
    await expect(page.getByText("Office 1")).toHaveCount(0);
    await expect(page.getByText("Office 2")).toBeVisible();
    expect(sent).toEqual([[`POST /me/office-invites/${id(1)}`, { answer: "no" }]]);
  });

  test("a name the server refuses is told at its field", async ({ page }) => {
    await answers(page, {
      "GET /office": { office: null },
      "GET /me/office-invites": { items: [] },
      "POST /office": refusal(400, "BAD_REQUEST", "Check the marked fields.", { fields: { name: "Taken." } }),
    });
    await page.goto("/en/account/office");
    await page.getByLabel("Name of the office").fill("Sagar Homes");
    await page.getByLabel("Kind").selectOption("builder");
    await page.getByRole("button", { name: "Open the office" }).click();
    await expect(page.getByText("Check the marked fields.")).toBeVisible();
    await expect(page.getByLabel("Name of the office")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel("Kind")).toHaveValue("builder");
  });

  test("an owner gives a role, takes an invitation back and sees what is registered", async ({ page }) => {
    const invites = [{ id: id(5), role: "member", createdAt: AT, endsAt: AT, invitedBy: "Meena" }];
    const reg = (result: string, reference: string) => ({
      id: id(reference.length),
      kind: "rera_agent",
      reference,
      result,
      note: null,
      expiresAt: null,
    });
    const registrations = [reg("passed", "A"), reg("pending", "BB"), reg("expired", "CCC"), reg("failed", "DDDD")];
    const sent = await answers(page, {
      "GET /features": { bulkImport: false },
      "GET /office": inTurn(
        office("owner", { invites, registrations }),
        office("owner", { invites, registrations }),
        office("owner"),
      ),
      [`PATCH /office/members/${id(11)}`]: {},
      [`DELETE /office/invites/${id(5)}`]: null,
    });
    await page.goto("/en/account/office");
    await expect(
      page.getByText("Buyers see this name once a registration of the office has passed its check."),
    ).toBeVisible();
    await expect(row(page, 11)).toContainText("4 open listings");
    await expect(row(page, 11)).toContainText("identity not checked yet");
    for (const state of ["Passed", "Being checked", "Ended", "Not passed"])
      await expect(page.getByText(state, { exact: true })).toBeVisible();
    await page.getByLabel("Role of Person 11").selectOption("manager");
    await expect.poll(() => sent.length).toBe(1);
    await expect(page.getByText(/^Sent 15 Jan 2026 by Meena/)).toBeVisible();
    await page.getByRole("button", { name: "Withdraw" }).click();
    await expect(page.getByRole("button", { name: "Withdraw" })).toHaveCount(0);
    expect(sent).toEqual([
      [`PATCH /office/members/${id(11)}`, { role: "manager" }],
      [`DELETE /office/invites/${id(5)}`, null],
    ]);
  });

  test("a manager looks after members only", async ({ page }) => {
    await answers(page, { "GET /office": office("manager") });
    await page.goto("/en/account/office");
    await expect(row(page, 11).getByRole("button", { name: "Remove from the office" })).toBeVisible();
    await expect(row(page, 11).getByRole("checkbox").first()).toBeEnabled();
    await expect(row(page, 12).getByRole("button")).toHaveCount(0);
    await expect(row(page, 10).getByRole("button", { name: "Leave the office" })).toBeVisible();
    // Who becomes a manager is for the owner to say.
    await expect(page.getByLabel(/^Role/)).toHaveCount(0);
  });

  test("the last person closes the office, and otherwise somebody takes over", async ({ page }) => {
    const alone = office("owner", { members: [member(10, "owner")] });
    const sent = await answers(page, {
      "GET /office": inTurn(office("owner"), alone, { office: null }),
      "GET /me/office-invites": { items: [] },
      [`DELETE /office/members/${id(11)}?to=${id(12)}`]: null,
      [`DELETE /office/members/${id(10)}`]: null,
    });
    await page.goto("/en/account/office");
    await row(page, 11).getByRole("button", { name: "Remove from the office" }).click();
    // Only those who may work with listings and chats can take them.
    await expect(row(page, 11).getByLabel("Who takes over").locator("option")).toHaveText([
      "The owner",
      "Person 10",
      "Person 12",
    ]);
    await row(page, 11).getByLabel("Who takes over").selectOption({ label: "Person 12" });
    await row(page, 11).getByRole("button", { name: "Yes, end it" }).click();
    await expect(row(page, 11)).toHaveCount(0);
    await row(page, 10).getByRole("button", { name: "Leave the office" }).click();
    await expect(page.getByText("You are the last person here, so the office closes.")).toBeVisible();
    await page.getByRole("button", { name: "Yes, end it" }).click();
    await expect(page.getByRole("heading", { name: "Open an office" })).toBeVisible();
    expect(sent.map(([name]) => name)).toEqual([
      `DELETE /office/members/${id(11)}?to=${id(12)}`,
      `DELETE /office/members/${id(10)}`,
    ]);
  });
});

test.describe("programs of an office", () => {
  test.use({ ...asksItself, storageState: stateOf("owner") });

  const NOTHING = {
    "GET /features": { partners: true },
    "GET /office/keys": { items: [] },
    "GET /office/addresses": { items: [], failed: [] },
    "GET /office/sign-in": { redirectUrl: "https://here.example/back", signIn: null },
  };
  const as = (role: string) => ({ "GET /office": { office: {}, me: { role } } });

  test("closed until it is switched on, and only for those who lead an office", async ({ page }) => {
    await answers(page, { "GET /features": { partners: false } });
    await page.goto("/en/account/partners");
    await expect(page.getByText("This is not open yet.")).toBeVisible();
    await page.unrouteAll();
    await answers(page, { ...NOTHING, ...as("member") });
    await page.reload();
    await expect(page.getByText("Only the owner or a manager of an office sets this up.")).toBeVisible();
    await expect(page.getByLabel("Name of the key")).toHaveCount(0);
  });

  test("a key is shown once, needs a right, and is ended", async ({ page }) => {
    const key = {
      id: id(1),
      name: "Our program",
      shown: "pk_ab",
      rights: ["listings.read"],
      endsAt: "2099-01-01T00:00:00.000Z",
      endedAt: null,
      lastUsedAt: AT,
      madeBy: "Ravi",
    };
    const sent = await answers(page, {
      ...NOTHING,
      ...as("owner"),
      "GET /office/keys": inTurn({ items: [] }, { items: [key] }, { items: [{ ...key, endedAt: AT }] }),
      "POST /office/keys": { key: "pk_ab_the_whole_secret" },
      [`DELETE /office/keys/${id(1)}`]: null,
    });
    await page.goto("/en/account/partners");
    await page.getByLabel("Name of the key").fill(" Our program ");
    await page.getByLabel("Days until it ends").fill("30");
    const make = page.getByRole("button", { name: "Make a key" });
    // A key without a right could do nothing.
    await expect(make).toBeDisabled();
    await page.getByRole("checkbox", { name: "Read enquiries" }).check();
    await page.getByRole("checkbox", { name: "Read listings" }).check();
    await page.getByRole("checkbox", { name: "Read enquiries" }).uncheck();
    await make.click();
    await expect(page.getByText("pk_ab_the_whole_secret")).toBeVisible();
    await expect(page.getByText("Copy it now. It is not shown again.")).toBeVisible();
    await expect(page.getByText(/Last used 15 Jan 2026/)).toBeVisible();
    await page.getByRole("button", { name: "End this key" }).click();
    await expect(page.getByText("Ended", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "End this key" })).toHaveCount(0);
    expect(sent).toEqual([
      ["POST /office/keys", { name: "Our program", rights: ["listings.read"], days: 30 }],
      [`DELETE /office/keys/${id(1)}`, null],
    ]);
    await page.reload();
    await expect(page.getByText("Ended", { exact: true })).toBeVisible();
    await expect(page.getByText("pk_ab_the_whole_secret")).toHaveCount(0);
  });

  test("an address hears of what was chosen, and shows what did not arrive", async ({ page }) => {
    const address = { id: id(2), url: "https://office.example/hook", events: ["lead.created"] };
    const failed = [
      { id: id(3), addressId: id(2), kind: "lead.created", createdAt: AT, lastAnswer: "500" },
      { id: id(4), addressId: id(99), kind: "listing.changed", createdAt: AT, lastAnswer: null },
    ];
    const sent = await answers(page, {
      ...NOTHING,
      ...as("manager"),
      "GET /office/addresses": inTurn(
        { items: [], failed: [] },
        { items: [address], failed },
        { items: [], failed: [] },
      ),
      "POST /office/addresses": { secret: "whsec_1" },
      [`DELETE /office/addresses/${id(2)}`]: null,
    });
    await page.goto("/en/account/partners");
    await page.getByLabel("Address (https)").fill("https://office.example/hook");
    await page.getByRole("checkbox", { name: "A new enquiry" }).check();
    await page.getByRole("button", { name: "Add the address" }).click();
    await expect(page.getByText("whsec_1")).toBeVisible();
    await expect(page.getByText("Not delivered")).toHaveCount(1);
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page.getByText("Not delivered")).toHaveCount(0);
    expect(sent[0]).toEqual([
      "POST /office/addresses",
      { url: "https://office.example/hook", events: ["lead.created"] },
    ]);
  });

  test("sign-in through the office's own system is proved by its domain", async ({ page }) => {
    const signIn = {
      issuer: "https://id.office.example",
      clientId: "c1",
      domain: "office.example",
      provedAt: null,
      record: { name: "_check.office.example", value: "proof-1" },
      startUrl: "https://here.example/en/team/office.example",
    };
    const redirectUrl = "https://here.example/back";
    const sent = await answers(page, {
      ...NOTHING,
      ...as("owner"),
      "GET /office/sign-in": inTurn(
        { redirectUrl, signIn: null },
        { redirectUrl, signIn },
        { redirectUrl, signIn: { ...signIn, provedAt: AT } },
        { redirectUrl, signIn: null },
      ),
      "PUT /office/sign-in": {},
      "POST /office/sign-in/proof": {},
      "DELETE /office/sign-in": null,
    });
    await page.goto("/en/account/partners");
    await expect(page.getByText(redirectUrl)).toBeVisible();
    await page.getByLabel("Issuer address").fill("https://id.office.example");
    await page.getByLabel("Client id").fill("c1");
    await page.getByLabel("Client secret").fill("not-a-real-one");
    await expect(page.getByLabel("Client secret")).toHaveAttribute("type", "password");
    await page.getByLabel("Email domain").fill("office.example");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Not proved yet")).toBeVisible();
    await expect(page.getByText("proof-1")).toBeVisible();
    // The secret does not stay in the page once it is saved.
    await expect(page.getByLabel("Client secret")).toHaveValue("");
    await page.getByRole("button", { name: "Check the record" }).click();
    await expect(page.getByText("Proved", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: signIn.startUrl })).toBeVisible();
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page.getByText("Proved", { exact: true })).toHaveCount(0);
    expect(sent.map(([name]) => name)).toEqual([
      "PUT /office/sign-in",
      "POST /office/sign-in/proof",
      "DELETE /office/sign-in",
    ]);
  });

  test("a manager sees the sign-in of the office and cannot set it up", async ({ page }) => {
    await answers(page, { ...NOTHING, ...as("manager") });
    await page.goto("/en/account/partners");
    await expect(page.getByText("Only the owner of the office can set this up or change it.")).toBeVisible();
    await expect(page.getByLabel("Client secret")).toHaveCount(0);
  });
});

test.describe("many listings at once", () => {
  test.use({ ...asksItself, storageState: stateOf("owner") });

  const DAY = { perDay: 50, left: 20 };
  const one = (state: string, some: object = {}) => ({
    id: id(1),
    fileName: "homes.csv",
    state,
    rowsTotal: 3,
    rowsWrong: 1,
    createdAt: AT,
    stoppedCode: null,
    archiveReady: false,
    counts: { waiting: 2, wrong: 1 },
    day: DAY,
    rows: [],
    ...some,
  });
  const line = (n: number, state: string, some: object = {}) => ({
    line: n,
    state,
    problems: [],
    pictures: [],
    offerId: null,
    address: `House ${n}`,
    ...some,
  });
  const PATH = `/imports/${id(1)}`;

  test("a file is checked first, and a wrong one says why at the field", async ({ page }) => {
    const reason = { en: "The heading “price” is missing.", hi: "“price” शीर्षक नहीं है।" };
    const list = { items: [{ ...one("undone"), fileName: "old.csv" }], day: DAY, mostRows: 500 };
    const sent = await answers(page, {
      "GET /imports": list,
      "POST /imports": inTurn(refusal(400, "BAD_REQUEST", "Look at the file.", { reason }), { id: id(1) }),
      [`GET ${PATH}`]: one("checked"),
    });
    await page.goto("/en/account/import");
    await expect(page.getByText("Today you can bring in 20 more of 50 listings.")).toBeVisible();
    await expect(page.locator("li").filter({ hasText: "old.csv" })).toContainText("Taken back");
    const file = (text: string) => ({ name: "homes.csv", mimeType: "text/csv", buffer: Buffer.from(text) });
    await page.getByLabel("CSV file").setInputFiles(file("a,b"));
    await expect(page.getByText(reason.en)).toBeVisible();
    await page.getByLabel("CSV file").setInputFiles(file("address,price\nघर,1"));
    await page.waitForURL(`**/en/account/import/${id(1)}`);
    expect(sent).toEqual([
      ["POST /imports", { fileName: "homes.csv", file: "a,b" }],
      ["POST /imports", { fileName: "homes.csv", file: "address,price\nघर,1" }],
    ]);
  });

  test("the rows begin only with the seller's yes to a public place", async ({ page }) => {
    const { publicPlace } = await (await page.request.get("/v1/features")).json();
    const wrong = line(2, "wrong", {
      problems: [
        { field: "price", code: "BAD", column: { en: "Price", hi: "कीमत" }, en: "Not a number", hi: "अंक नहीं" },
      ],
    });
    const rows = [line(1, "waiting"), wrong, line(3, "waiting")];
    const sent = await answers(page, {
      [`GET ${PATH}`]: inTurn(
        one("checked", { rows }),
        one("running", { rows, counts: { waiting: 1, made: 1, wrong: 1 } }),
      ),
      [`POST ${PATH}/start`]: {},
    });
    await page.goto(`/en/account/import/${id(1)}`);
    const start = page.getByRole("button", { name: "Start with 2 rows" });
    await expect(start).toBeDisabled();
    await expect(page.getByText("Price: Not a number")).toBeVisible();
    await expect(page.getByText("House 1")).toBeVisible();
    await page.getByLabel("Only rows with problems").check();
    await expect(page.getByText("House 1")).toHaveCount(0);
    await expect(page.getByText("House 2")).toBeVisible();
    await page.getByLabel(publicPlace.en).check();
    await start.click();
    await expect(page.getByRole("progressbar", { name: "Progress" })).toHaveAttribute("value", "1");
    await expect(page.getByRole("progressbar", { name: "Progress" })).toHaveAttribute("max", "2");
    expect(sent).toEqual([[`POST ${PATH}/start`, { publicPlace: publicPlace.version }]]);
  });

  test("a row that may be listed already is the seller's to answer", async ({ page }) => {
    const candidates = [{ id: id(7), typedAddress: "House 9", areaSqft: 1200, metres: 15 }];
    const match = (n: number) =>
      line(n, "match", { problems: [{ field: "", code: "MATCH", candidates, hidden: n === 2 ? 1 : 0 }] });
    const rows = [match(1), match(2)];
    const sent = await answers(page, {
      [`GET ${PATH}`]: inTurn(
        one("done", { rows, counts: { match: 2 }, stoppedCode: "DAY_FULL" }),
        one("done", { rows: [line(1, "made", { offerId: id(8) }), match(2)], counts: { made: 1, match: 1 } }),
      ),
      [`POST ${PATH}/rows/1/match`]: {},
      [`POST ${PATH}/rows/2/match`]: {},
    });
    await page.goto(`/en/account/import/${id(1)}`);
    await expect(page.getByText("The number for today is reached. It goes on tomorrow.")).toBeVisible();
    await expect(page.getByText("House 9, 1,200 sq ft, 15 m away").first()).toBeVisible();
    await expect(page.getByText("1 more likely matches are not public yet and cannot be shown.")).toHaveCount(1);
    await page.getByRole("button", { name: "The same place" }).first().click();
    await expect(page.getByRole("link", { name: "Open the listing" })).toHaveAttribute(
      "href",
      `/en/account/offers/${id(8)}`,
    );
    await page.getByRole("button", { name: "It is another place" }).click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent).toEqual([
      [`POST ${PATH}/rows/1/match`, { answer: "same", propertyId: id(7) }],
      [`POST ${PATH}/rows/2/match`, { answer: "different" }],
    ]);
  });

  test("all are sent in several steps, those that lack something are named, and the file is taken back", async ({
    page,
  }) => {
    const rows = [line(1, "made", { offerId: id(8) })];
    const sent = await answers(page, {
      [`GET ${PATH}`]: inTurn(
        one("done", { rows, counts: { made: 3 } }),
        one("done", { rows, counts: { made: 3 } }),
        one("undone", { rows: [], counts: { undone: 3 } }),
      ),
      [`POST ${PATH}/submit`]: inTurn(
        { sent: 1, lacking: [{ id: id(20) }], more: true },
        { sent: 1, lacking: [], more: false },
      ),
      [`POST ${PATH}/undo`]: {},
    });
    await page.goto(`/en/account/import/${id(1)}`);
    await page.getByRole("button", { name: "Send all for checking" }).click();
    await expect(page.getByText("2 sent, 1 lack something.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Complete listing 1" })).toHaveAttribute(
      "href",
      `/en/account/offers/${id(20)}`,
    );
    const back = page.getByRole("button", { name: "Take back" });
    await expect(back).toBeDisabled();
    await page.getByLabel("Yes, take it back").check();
    await back.click();
    await expect(page.getByRole("heading", { name: "Take this file back" })).toHaveCount(0);
    expect(sent).toEqual([
      [`POST ${PATH}/submit`, {}],
      [`POST ${PATH}/submit`, { after: id(20) }],
      [`POST ${PATH}/undo`, null],
    ]);
  });
});
