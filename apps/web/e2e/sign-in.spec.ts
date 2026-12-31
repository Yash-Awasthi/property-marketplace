import { expect, test } from "@playwright/test";
import { noWorker } from "./people";

test.use(noWorker);

test("a code that does not come by WhatsApp can be asked for by SMS", async ({ page }) => {
  await page.clock.install();
  const asked: { by?: string }[] = [];
  await page.route("**/v1/auth/codes", async (route) => {
    const body = route.request().postDataJSON();
    asked.push(body);
    const by = body.by ?? "whatsapp";
    await route.fulfill({ status: 202, json: { sent: true, by, smsToo: by === "whatsapp" } });
  });
  await page.goto("/en/sign-in");
  await page.getByRole("textbox").fill("9876543210");
  await page.getByRole("button", { name: "Send the code" }).click();
  await expect(page.getByText("Look in WhatsApp.")).toBeVisible();
  const bySms = page.getByRole("button", { name: /Send it by SMS/ });
  await page.clock.runFor(20_000);
  await expect(bySms).toBeHidden();
  await page.clock.runFor(11_000);
  await bySms.click();
  await expect(page.getByText("Look in WhatsApp.")).toBeHidden();
  await expect(bySms).toBeHidden();
  expect(asked.map((one) => one.by)).toEqual([undefined, "sms"]);
});
