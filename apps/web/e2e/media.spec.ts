import { type Browser, expect, type Page, test } from "@playwright/test";
import { asksItself, stateOf } from "./people";

test.use(asksItself);

test.describe.configure({ mode: "serial" });

/** The files of one of the owner's demonstration offers. */
async function openOffer(browser: Browser, before?: (page: Page) => Promise<unknown>) {
  const context = await browser.newContext({ storageState: stateOf("owner"), baseURL: process.env.E2E_URL });
  const page = await context.newPage();
  const answer = await page.request.get("/v1/me/offers");
  const { items } = (await answer.json()) as { items: { id: string; status: string }[] };
  const { id } = items.find((item) => item.status === "live")!;
  await before?.(page);
  await page.goto(`/en/account/offers/${id}`);
  await expect(page.getByRole("heading", { name: "Photos and other media" })).toBeVisible();
  return { context, page, id };
}

test("a video goes on where it stopped when the connection comes back", async ({ browser }) => {
  test.setTimeout(120_000);
  const { context, page } = await openOffer(browser);
  const offsets: string[] = [];
  let lost = false;
  await page.route("**/v1/uploads/media/*", async (route) => {
    const offset = route.request().headers()["upload-offset"];
    if (offset === undefined) return route.continue();
    offsets.push(offset);
    if (offsets.length === 2 && !lost) {
      lost = true;
      await context.setOffline(true);
      return route.abort("internetdisconnected");
    }
    return route.continue();
  });

  await page.getByLabel("Add", { exact: true }).selectOption("video");
  await page
    .getByLabel("Choose files")
    .setInputFiles({ name: "walk.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(9 * 2 ** 20, 1) });
  await expect(page.getByText("No connection. When it is back")).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "walk.mp4" })).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByRole("progressbar", { name: "walk.mp4" })).toHaveCount(0, { timeout: 60_000 });
  // The first part was not sent again.
  expect(offsets.filter((offset) => offset === "0")).toHaveLength(1);

  // These bytes are not a video, so the check refuses it and says why.
  const card = page.getByRole("listitem", { name: "Video, refused" });
  await expect(card).toContainText("Not an MP4, MOV or WebM video", { timeout: 40_000 });
  await card.getByRole("button", { name: "Remove" }).click();
  await expect(card).toHaveCount(0);
  await context.close();
});

test("the order of photos is changed with the keyboard and saved", async ({ browser }) => {
  const { context, page } = await openOffer(browser);
  const card = (place: number) => page.getByRole("listitem", { name: new RegExp(`^Photos, file ${place} of`) });
  const source = (place: number) => card(place).getByRole("img").getAttribute("src");
  await expect(card(2)).toBeVisible();
  const first = (await source(1))!;
  const second = (await source(2))!;

  await card(1).getByRole("button", { name: "Move later" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Moved to place 2 of")).toBeVisible();
  await expect(card(2).getByRole("button", { name: "Move later" })).toBeFocused();

  await page.reload();
  await expect(card(1).getByRole("img")).toHaveAttribute("src", second);
  await expect(card(2).getByRole("img")).toHaveAttribute("src", first);

  await card(2).getByRole("button", { name: "Move earlier" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Moved to place 1 of")).toBeVisible();
  await expect(card(1).getByRole("img")).toHaveAttribute("src", first);
  await context.close();
});

test("a waiting and a hidden file say so and show no picture", async ({ browser }) => {
  const file = (id: string, state: string, rejectedReason: string) => ({
    id,
    kind: "photo",
    state,
    rejectedReason,
    variants: [{ width: 480, height: 360, url: `/v1/files/${id}/480.webp` }],
    hostedUrl: null,
    altered: false,
    label: null,
    position: 0,
    bytes: 1000,
    uploadedBytes: 1000,
    hiddenUntil: "2030-01-15T00:00:00.000Z",
  });
  const { context, page } = await openOffer(browser, (page) =>
    page.route(/\/v1\/offers\/[0-9a-f-]{36}$/, async (route) => {
      const answer = await route.fetch();
      const offer = await answer.json();
      offer.media = [file("waits", "checking", "looked_at"), file("hidden", "rejected", "hidden_by_staff")];
      await route.fulfill({ response: answer, json: offer });
    }),
  );
  const waiting = page.getByRole("listitem", { name: "Photos, file 1 of 1" });
  await expect(waiting).toContainText("Waiting for a person");
  await expect(waiting.getByRole("img")).toHaveCount(0);
  const hidden = page.getByRole("listitem", { name: "Photos, refused" });
  await expect(hidden).toContainText("Hidden by our staff");
  await expect(hidden).toContainText("brought back until 15 Jan 2030");
  await expect(hidden.getByRole("img")).toHaveCount(0);
  await context.close();
});
