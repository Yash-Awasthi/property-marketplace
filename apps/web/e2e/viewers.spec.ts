import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { noWorker, pictures } from "./people";
import { query } from "./stack";

// One worker for all: they share the rows that are added below.
test.describe.configure({ mode: "default" });
test.use(noWorker);

/** No other test names this one, so none closes it or looks at its files. */
const PLACE = "Demonstration office, Civil Lines, Raipur";
const rowId = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;
const file = (n: number, name: string) => `/v1/files/${rowId(n)}/${name}`;
/** Its files are answered by the tests, because the demonstration has photos only. */
const FILES = [
  { n: 1, kind: "photo_360", key: file(1, "hall.jpg"), label: "Hall", hotspots: [{ to: rowId(2), yaw: 10, pitch: 0 }] },
  { n: 3, kind: "photo_360", key: file(3, "roof.jpg"), label: "Roof" },
  { n: 2, kind: "photo_360", key: file(2, "kitchen.jpg"), label: "Kitchen" },
  { n: 4, kind: "scan_3d", key: file(4, "room.splat"), label: "Room" },
  { n: 5, kind: "model_3d", key: file(5, "house.glb"), label: "House" },
  { n: 6, kind: "video", key: file(6, "walk.mp4"), label: "Walk" },
  { n: 7, kind: "hosted_tour", hosted: "https://my.matterport.com/show?m=abcdefghijk" },
  { n: 8, kind: "floor_plan", key: file(8, "plan.jpg"), label: "Plan" },
];
const like = "00000000-0000-4000-9000-%";
let path = "";

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: process.env.E2E_URL });
  const [{ id }] = await query("select id from property where typed_address = $1", [PLACE]);
  const { sellers } = await (await page.request.get(`/v1/properties/${id}`)).json();
  path = `/en/property/${id}`;
  await query("delete from media where id::text like $1", [like]);
  for (const [position, { n, kind, key, label, hotspots, hosted }] of FILES.entries()) {
    const variants = key ? [{ width: 1200, height: 900, url: key }] : [];
    await query(
      `insert into media (id, offer_id, kind, state, variants, public_key, hosted_url, label, hotspots, position)
       values ($1, $2, $3::text::media_kind, 'ready', $4, $5, $6, $7, $8, $9)`,
      [
        rowId(n),
        sellers[0].offerId,
        kind,
        JSON.stringify(variants),
        key ?? null,
        hosted ?? null,
        label ?? null,
        JSON.stringify(hotspots ?? []),
        100 + position,
      ],
    );
  }
  await page.close();
});
test.afterAll(() => query("delete from media where id::text like $1", [like]));

/** Spots of a scan as the file holds them: place, size, colour, turn. */
function scan(count: number) {
  const bytes = Buffer.alloc(count * 32);
  for (let i = 0; i < count; i++) {
    const at = i * 32;
    for (const [axis, value] of [Math.sin(i), Math.cos(i * 1.7), Math.sin(i * 0.3)].entries())
      bytes.writeFloatLE(value, at + axis * 4);
    for (const axis of [0, 1, 2]) bytes.writeFloatLE(0.05, at + 12 + axis * 4);
    bytes.set([(i * 37) % 256, (i * 91) % 256, 200, 255, 255, 128, 128, 128], at + 24);
  }
  return bytes;
}
/** The smallest model that is one: a triangle. */
function glb() {
  const points = Buffer.alloc(36);
  for (const [i, value] of [0, 0, 0, 1, 0, 0, 0, 1, 0].entries()) points.writeFloatLE(value, i * 4);
  const json = JSON.stringify({
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] }],
    bufferViews: [{ buffer: 0, byteLength: points.length }],
    buffers: [{ byteLength: points.length }],
  });
  const part = (kind: string, content: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(content.length, 0);
    head.write(kind, 4);
    return Buffer.concat([head, content]);
  };
  const parts = [part("JSON", Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4))), part("BIN\0", points)];
  const head = Buffer.alloc(12);
  head.write("glTF", 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + parts[0]!.length + parts[1]!.length, 8);
  return Buffer.concat([head, ...parts]);
}

interface Given {
  body?: Buffer;
  status?: number;
  contentType?: string;
}
async function give(page: Page, name: string, given: Given) {
  let asked = 0;
  await page.route(`**/v1/files/*/${name}`, (route) => {
    asked++;
    return route.fulfill({ status: 200, ...given, headers: { "accept-ranges": "bytes" } });
  });
  return () => asked;
}
const jpeg = async (page: Page): Promise<Given> => ({
  body: (await pictures(page, 1))[0]!.buffer,
  contentType: "image/jpeg",
});

async function openPlace(browser: Browser, more: Parameters<Browser["newContext"]>[0] = {}) {
  const context = await browser.newContext({
    baseURL: process.env.E2E_URL,
    serviceWorkers: "block",
    viewport: { width: 1280, height: 800 },
    ...more,
  });
  return context.newPage();
}
/** What a canvas shows, to see that a press changed it. */
const seen = async (canvas: Locator) => (await canvas.screenshot()).toString("base64");
async function changes(page: Page, canvas: Locator, act: () => Promise<unknown>, what: string) {
  const before = await seen(canvas);
  await act();
  await expect.poll(async () => (await seen(canvas)) !== before, { message: `${what} changes the view` }).toBe(true);
  await page.waitForTimeout(150);
}

test("photos are gone through by button and key, seen together, and one chosen from them", async ({ browser }) => {
  const page = await openPlace(browser);
  await page.goto(path, { waitUntil: "networkidle" });
  const all = page.getByRole("button", { name: /^Show all \d+ photos$/ });
  const count = Number(/\d+/.exec((await all.textContent())!)![0]);
  expect(count).toBeGreaterThan(2);
  const [back, on] = [
    page.getByRole("button", { name: "Previous photo" }),
    page.getByRole("button", { name: "Next photo" }),
  ];
  const hero = page.locator("[data-hero]");
  if (await on.isVisible()) {
    await expect(back).toBeDisabled();
    for (let n = 1; n < count; n++) await on.click();
    await expect(on).toBeDisabled();
    await expect(page.getByText(`${count} / ${count}`)).toBeVisible();
  }

  await hero.getByRole("button").first().click();
  const dialog = page.getByRole("dialog", { name: new RegExp(`^Photos 1 of ${count}`) });
  await expect(dialog).toBeVisible();
  // The list goes round: before the first comes the last.
  await page.keyboard.press("ArrowLeft");
  const open = page.locator("dialog[open]");
  await expect(open.locator("strong")).toHaveText(`Photos ${count} of ${count}`);
  await page.keyboard.press("ArrowRight");
  await expect(open.locator("strong")).toHaveText(`Photos 1 of ${count}`);
  await open.getByRole("button", { name: "Next", exact: true }).click();
  await expect(open.locator("strong")).toHaveText(`Photos 2 of ${count}`);

  await open.getByRole("button", { name: "All photos" }).click();
  await expect(open.locator("strong")).toHaveText(`Photos (${count})`);
  // The keyboard stands on the photo one came from.
  await expect(open.locator("li button").nth(1)).toBeFocused();
  await open.locator("li button").nth(2).click();
  await expect(open.locator("strong")).toHaveText(`Photos 3 of ${count}`);
  await expect(open.getByRole("button", { name: "All photos" })).toBeFocused();
  await expect(open.getByRole("link", { name: "Report" })).toHaveAttribute("href", /\/en\/report\?type=media&id=/);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.context().close();
});

test("a photo that does not come says so, and the next one still opens", async ({ browser }) => {
  const page = await openPlace(browser);
  await page.goto(path, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Floor plan" }).click();
  // Its file is not on the server.
  await expect(page.locator("dialog[open]").getByRole("alert")).toHaveText(
    "This could not be loaded. Close this and try again.",
  );
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await give(page, "plan.jpg", await jpeg(page));
  await page.getByRole("button", { name: "Floor plan" }).click();
  await expect(page.locator("dialog[open] img")).toBeVisible();
  await expect(page.locator("dialog[open]").getByRole("alert")).toHaveCount(0);
  await page.context().close();
});

test("a finger moves the photos from its first touch on, and a tap opens one", async ({ browser }) => {
  const page = await openPlace(browser, { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  await page.goto(path, { waitUntil: "networkidle" });
  const hero = page.locator("[data-hero]");
  const { x, y, width, height } = (await hero.boundingBox())!;
  const session = await page.context().newCDPSession(page);
  const swipe = async (by: number) => {
    const [from, middle] = [x + width / 2, y + height / 2];
    const at = (px: number) => ({ touchPoints: [{ x: px, y: middle }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", ...at(from) });
    for (let step = 1; step <= 6; step++)
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", ...at(from + (by * step) / 6) });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const on = hero.locator("[data-on]");
  const place = () => on.evaluate((one) => [...one.parentElement!.children].indexOf(one));
  // The first touch also wakes the part of the page, and must not be lost for that.
  await swipe(-150);
  await expect.poll(place).toBe(1);
  await swipe(150);
  await expect.poll(place).toBe(0);
  // There is nothing before the first.
  await swipe(150);
  await expect.poll(place).toBe(0);
  await expect(page.locator("dialog[open]")).toHaveCount(0);

  await page.reload({ waitUntil: "networkidle" });
  // A finger never holds quite still.
  await swipe(5);
  await expect(page.locator("dialog[open]")).toBeVisible();
  await page.context().close();
});

test("the 360 view turns by key, pointer and button, and one goes from room to room", async ({ browser }) => {
  const page = await openPlace(browser);
  await page.goto(path, { waitUntil: "networkidle" });
  for (const name of ["hall.jpg", "kitchen.jpg"]) await give(page, name, await jpeg(page));
  await page.getByRole("button", { name: "360 view" }).click();
  const dialog = page.locator("dialog[open]");
  const view = dialog.locator("[data-state]");
  const canvas = view.getByRole("img", { name: /^360 view: Hall/ });
  await expect(view).toHaveAttribute("data-state", "ready");
  await canvas.focus();
  await changes(page, canvas, () => page.keyboard.press("ArrowRight"), "a key");
  await changes(page, canvas, () => page.keyboard.press("ArrowUp"), "a key up");
  await changes(page, canvas, () => page.keyboard.press("+"), "closer by key");
  await changes(page, canvas, () => view.getByRole("button", { name: "Wider" }).click(), "wider by button");
  const { x, y } = (await canvas.boundingBox())!;
  await changes(
    page,
    canvas,
    async () => {
      await page.mouse.move(x + 100, y + 100);
      await page.mouse.down();
      await page.mouse.move(x + 260, y + 140, { steps: 5 });
      await page.mouse.up();
    },
    "the pointer",
  );

  // The room behind a door of this one comes first, then the others.
  const rooms = page.locator("dialog[open] li button");
  await expect(rooms).toHaveText(["Kitchen", "Roof"]);
  await expect(dialog.getByText("Hall, 1 of 3")).toBeVisible();
  await rooms.first().click();
  await expect(dialog.getByText("Kitchen, 3 of 3")).toBeVisible();
  await expect(view).toHaveAttribute("data-state", "ready");
  // A room whose file is missing takes nothing from the others.
  await page.locator("dialog[open] li button", { hasText: "Roof" }).click();
  await expect(view.getByRole("alert")).toHaveText("This 360 view could not be loaded.");
  await page.locator("dialog[open] li button", { hasText: "Hall" }).click();
  await expect(view).toHaveAttribute("data-state", "ready");
  await expect(view.getByRole("alert")).toHaveCount(0);
  await page.context().close();
});

test("a scan is fetched only on request, then turned and brought closer", async ({ browser }) => {
  const page = await openPlace(browser);
  const asked = await give(page, "room.splat", { body: scan(6000), contentType: "application/octet-stream" });
  await page.goto(path, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "3D scan", exact: true }).click();
  const start = page.getByRole("button", { name: "Open the 3D scan (10 to 30 MB)" });
  await expect(start).toBeVisible();
  expect(asked()).toBe(0);
  await start.click();
  const canvas = page.locator("dialog[open] canvas");
  await expect(canvas).toHaveAccessibleName(/^Room\. Drag or use the arrow keys/);
  await expect(page.locator("dialog[open]").getByText("Loading…")).toHaveCount(0);
  expect(asked()).toBe(1);
  await canvas.focus();
  await changes(page, canvas, () => page.keyboard.press("ArrowLeft"), "a key");
  await changes(page, canvas, () => page.keyboard.press("ArrowUp"), "a key up");
  await changes(page, canvas, () => page.getByRole("button", { name: "Closer" }).click(), "closer");
  const { x, y } = (await canvas.boundingBox())!;
  await changes(
    page,
    canvas,
    async () => {
      await page.mouse.move(x + 100, y + 100);
      await page.mouse.down();
      await page.mouse.move(x + 200, y + 100, { steps: 4 });
      await page.mouse.up();
    },
    "the pointer",
  );
  await changes(page, canvas, () => page.mouse.wheel(0, 400), "the wheel");
  await page.context().close();
});

for (const [what, given] of [
  ["missing", { status: 404, body: Buffer.alloc(0) }],
  ["empty", { body: Buffer.alloc(0) }],
  ["shorter than one spot", { body: Buffer.alloc(31) }],
] as const) {
  test(`a scan that is ${what} says so`, async ({ browser }) => {
    const page = await openPlace(browser);
    await give(page, "room.splat", given);
    await page.goto(path, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "3D scan", exact: true }).click();
    await page.getByRole("button", { name: /^Open the 3D scan/ }).click();
    await expect(page.locator("dialog[open]").getByRole("alert")).toHaveText(
      "This could not be loaded. Close this and try again.",
    );
    await page.context().close();
  });
}

test("a model opens, and one that is not a model says so", async ({ browser }) => {
  const page = await openPlace(browser);
  await give(page, "house.glb", { body: glb(), contentType: "model/gltf-binary" });
  await page.goto(path, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "3D model" }).click();
  await expect(page.locator("dialog[open] model-viewer")).toHaveAttribute("alt", "House");
  await expect(page.locator("dialog[open]").getByText("Loading…")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator("dialog[open]").getByRole("alert")).toHaveCount(0);
  await page.unrouteAll();
  await give(page, "house.glb", { body: Buffer.from("not a model"), contentType: "model/gltf-binary" });
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "3D model" }).click();
  await expect(page.locator("dialog[open]").getByRole("alert")).toBeVisible({ timeout: 20_000 });
  await page.context().close();
});

test("a video that cannot be played says so", async ({ browser }) => {
  const page = await openPlace(browser);
  await give(page, "walk.mp4", { body: Buffer.from("not a video"), contentType: "video/mp4" });
  await page.goto(path, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Video", exact: true }).click();
  await expect(page.locator("dialog[open]").getByRole("alert")).toBeVisible();
  await page.context().close();
});

test("a tour of another site stands in a frame that may do little", async ({ browser }) => {
  const page = await openPlace(browser);
  await page.route("https://my.matterport.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>x</title><p>The tour</p>" }),
  );
  await page.goto(path, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Virtual tour" }).click();
  const frame = page.locator("dialog[open] iframe");
  await expect(frame.contentFrame().getByText("The tour")).toBeVisible();
  // It can neither lead the whole window away nor send forms.
  expect((await frame.getAttribute("sandbox"))!.split(" ").sort()).toEqual([
    "allow-popups",
    "allow-same-origin",
    "allow-scripts",
  ]);
  await page.context().close();
});
