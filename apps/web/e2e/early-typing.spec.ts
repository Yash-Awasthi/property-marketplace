import { expect, test } from "@playwright/test";
import { noWorker } from "./people";

test.use(noWorker);

test("a number typed before the scripts have run is the one that is sent", async ({ page }) => {
  await page.route("**/v1/auth/codes", (route) => route.fulfill({ json: { sent: true } }));
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route(/\/_astro\/.*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/en/sign-in", { waitUntil: "commit" });
  const field = page.getByLabel(/mobile/i);
  await field.fill("9000000009");
  // The button is pressed in the moment the form comes alive.
  await field.evaluate((input) => {
    const form = input.closest("form")!;
    const look = () => {
      if (Object.keys(form).some((key) => key.startsWith("__reactProps"))) form.requestSubmit();
      else setTimeout(look);
    };
    // Pressed a little too early, the browser would send the form itself and load the page again.
    window.addEventListener("submit", (event) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      setTimeout(look);
    });
    look();
  });
  const asked = page.waitForRequest("**/v1/auth/codes");
  release();
  expect((await asked).postDataJSON()).toEqual({ contact: "9000000009" });
});
