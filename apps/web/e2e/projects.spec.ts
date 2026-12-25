import { expect, test } from "@playwright/test";
import { inspect } from "./inspect";

/** The builder of the demonstration data. */
const BUILDER = "+919000000003";

test("a builder adds a unit type and a registration, and buyers compare them on a phone", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({
    viewport: { width: 360, height: 740 },
    isMobile: true,
    hasTouch: true,
    baseURL: process.env.E2E_URL,
  });
  const page = await context.newPage();
  await page.goto("/en/sign-in?next=/en/account");
  await page.getByLabel(/mobile/i).fill(BUILDER);
  await page.getByRole("button", { name: /code/i }).click();
  await expect(page.getByLabel(/code/i)).toBeVisible();
  const { text } = await (await page.request.get(`/v1/dev/last-text?to=${BUILDER}`)).json();
  await page.getByLabel(/code/i).fill(/\b\d{6}\b/.exec(text)![0]);
  await page.getByRole("button", { name: /sign in|continue/i }).click();
  await page.waitForURL((url) => url.pathname === "/en/account");

  const { items } = await (await page.request.get("/v1/me/offers?limit=50")).json();
  const offer = items.find(
    (item: { type: string; status: string }) => item.type === "project" && item.status === "live",
  );
  await page.goto(`/en/account/offers/${offer.id}`);

  const units = page.getByRole("region", { name: "Unit types" });
  await units.getByRole("button", { name: "Add a unit type" }).click();
  // Hindi, because other tests read the Hindi page of this project.
  await units.getByLabel(/^Name/).fill("दो कमरे");
  await units.getByLabel("Carpet area in square feet").fill("640");
  await units.getByLabel("Price").fill("32 lakh");
  await units.getByRole("button", { name: "Save" }).click();
  await expect(units.getByRole("listitem")).toContainText("दो कमरे");

  const registrations = page.getByRole("region", { name: "RERA registrations" });
  await registrations.getByRole("button", { name: "Add a registration" }).click();
  await registrations.getByLabel("Registration number").fill("CG/2026/000111");
  await registrations.getByRole("button", { name: "Save" }).click();
  await expect(registrations.getByRole("listitem")).toContainText("CG/2026/000111");

  const faults: string[] = [];
  for (const lang of ["en", "hi"]) faults.push(...(await inspect(page, `/${lang}/projects/${offer.propertyId}`)));
  expect(faults).toEqual([]);
  await page.goto(`/en/projects/${offer.propertyId}`);
  const row = page.getByRole("row", { name: /दो कमरे/ });
  await expect(row).toContainText("32 lakh");
  await expect(row).toContainText("as on");

  await page.goto(`/en/account/offers/${offer.id}`);
  page.on("dialog", (dialog) => dialog.accept());
  for (const name of ["दो कमरे", "CG/2026/000111"]) {
    await page.getByRole("button", { name: `Remove ${name}` }).click();
    await expect(page.getByRole("button", { name: `Remove ${name}` })).toHaveCount(0);
  }
  await context.close();
});
