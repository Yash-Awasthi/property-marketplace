import { expect, test } from "@playwright/test";
import { PEOPLE, stateOf, type Who } from "./people";

for (const who of Object.keys(PEOPLE) as Who[]) {
  test(`${who} signs in with a code`, async ({ page }) => {
    await page.goto("/en/sign-in?next=/en/account");
    // Shown by the first script of the form. A click before it does nothing.
    await expect(page.getByRole("button", { name: /passkey/i })).toBeVisible();
    await page.getByLabel(/mobile/i).fill(PEOPLE[who]);
    await page.getByRole("button", { name: /code/i }).click();
    const code = page.getByLabel(/code/i);
    await expect(code).toBeVisible();
    const inbox = await page.request.get(`/v1/dev/last-text?to=${PEOPLE[who]}`);
    expect(inbox.ok(), `${inbox.status()} ${await inbox.text()}`).toBe(true);
    const { text } = await inbox.json();
    await code.fill(/\b\d{6}\b/.exec(text)![0]);
    await page.getByRole("button", { name: /sign in|continue/i }).click();
    await page.waitForURL((url) => url.pathname === "/en/account");
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("Sign in");
    await page.context().storageState({ path: stateOf(who) });
  });
}
