import { expect, test } from "@playwright/test";
import { stateOf } from "./people";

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
  await page.goto("/en/account/settings");
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await expect(page.getByRole("button", { name: /Remove/ })).toBeVisible();

  // Only this browser forgets the session, so the other tests keep theirs.
  await context.clearCookies();
  await page.goto("/en/sign-in?next=/en/staff");
  await page.getByRole("button", { name: "Use a passkey" }).click();
  await page.waitForURL((url) => url.pathname === "/en/staff");
  await expect(page.getByRole("navigation", { name: "Work queues" })).toBeVisible();

  // An address of another site in the link is ignored.
  await context.clearCookies();
  await page.goto(`/en/sign-in?next=${encodeURIComponent("//example.com")}`);
  await page.getByRole("button", { name: "Use a passkey" }).click();
  await page.waitForURL((url) => url.hostname === "localhost" && url.pathname === "/en/account");
});
