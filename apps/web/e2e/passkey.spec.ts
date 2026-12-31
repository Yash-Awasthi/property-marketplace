import { expect, test } from "@playwright/test";
import { PEOPLE, stateOf } from "./people";
import { dropPasskeys, endFreshCheck } from "./stack";

test.use({ storageState: stateOf("admin") });

test("a person adds a passkey and signs in with it", async ({ page, context }) => {
  const browser = await context.newCDPSession(page);
  await browser.send("WebAuthn.enable");
  await browser.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await page.addInitScript(() => {
    Object.assign(PublicKeyCredential, {
      signalUnknownCredential: async (known: { rpId: string }) => {
        document.documentElement.dataset.told = known.rpId;
      },
    });
  });
  await page.goto("/en/account/settings");
  await endFreshCheck(page);
  const add = page.getByRole("button", { name: "Add a passkey" });
  await add.click();
  // Adding a passkey asks first for a code that shows it is really this person.
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Send me a code" }).click();
  await expect(dialog.getByLabel("Code", { exact: true })).toBeFocused();
  const { text } = await (await page.request.get(`/v1/dev/last-text?to=${PEOPLE.admin}`)).json();
  await dialog.getByLabel("Code", { exact: true }).fill(/\b\d{6}\b/.exec(text)![0]);
  await dialog.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("button", { name: /Remove/ })).toBeVisible();

  // Only this browser forgets the session, so the other tests keep theirs.
  await context.clearCookies();
  // This device had a passkey, so it stands among the suggestions, and this one is chosen at once.
  await page.goto("/en/sign-in?next=/en/staff");
  await page.waitForURL((url) => url.pathname === "/en/staff");
  await expect(page.getByRole("navigation", { name: "Work queues" })).toBeVisible();
  await page.goto("/en/account/settings");
  await add.click();
  await expect(page.getByText("This device already has a passkey for your account.")).toBeVisible();

  // Another device does not know that there is one, and has the button. An address of another site is ignored.
  const elsewhere = async (next: string) => {
    await context.clearCookies();
    await page.evaluate(() => localStorage.removeItem("passkey-here"));
    await page.goto(`/en/sign-in?next=${encodeURIComponent(next)}`);
    await page.getByRole("button", { name: "Use a passkey" }).click();
  };
  await elsewhere("//example.com");
  await page.waitForURL((url) => url.hostname === "localhost" && url.pathname === "/en/account");

  // Removed from the account, but still in the password manager.
  await dropPasskeys(page);
  await elsewhere("/en/account");
  await expect(page.getByText("This passkey was removed from the account.")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-told", "localhost");
});
