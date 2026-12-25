import { expect, test } from "@playwright/test";
import { close, fits, go, newPerson, see } from "./people";

test("a resident writes a review of a place, sees it there and deletes it", async ({ browser }) => {
  const person = await newPerson(browser, "Resident", { slow: false });
  const { page } = person;
  const found = await (await page.request.get("/v1/localities?q=Shankar%20Nagar")).json();
  await go(page, `/hi/locality/${found.items[0].id}`);
  await expect(page.getByRole("heading", { name: "यहाँ रहने वाले क्या कहते हैं" })).toBeVisible();

  const words = `पानी दिन में दो बार आता है और गलियाँ शांत हैं। ${person.phone.slice(-4)}`;
  await page.getByLabel("पानी", { exact: true }).selectOption("4");
  await page.getByLabel("यहाँ रहना कैसा है?").fill(words);
  await page.getByRole("button", { name: "समीक्षा भेजें" }).click();
  await see(page.getByText("आपकी समीक्षा सहेज ली गई।")).toBeVisible();
  const listed = page.getByRole("listitem").filter({ hasText: words });
  await see(listed.getByText("हमें कैसे पता: उनका अपना कहना, जाँचा नहीं गया")).toBeVisible();
  await expect(listed.getByRole("link", { name: "इस समीक्षा की शिकायत करें" })).toBeVisible();
  await fits(page);

  await page.getByRole("button", { name: "मेरी समीक्षा हटाएँ" }).click();
  await see(page.getByText("आपकी समीक्षा हटा दी गई।")).toBeVisible();
  await see(listed).toHaveCount(0);
  await close(person);
});
